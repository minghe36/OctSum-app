use std::{
    collections::HashMap,
    io::{Cursor, Read},
    path::Path,
};
fn read_u32(cursor: &mut Cursor<&[u8]>) -> Result<u32, String> {
    let mut buf = [0u8; 4];
    cursor
        .read_exact(&mut buf)
        .map_err(|e| format!("读取 GGUF u32 失败：{}", e))?;
    Ok(u32::from_le_bytes(buf))
}

fn read_u64(cursor: &mut Cursor<&[u8]>) -> Result<u64, String> {
    let mut buf = [0u8; 8];
    cursor
        .read_exact(&mut buf)
        .map_err(|e| format!("读取 GGUF u64 失败：{}", e))?;
    Ok(u64::from_le_bytes(buf))
}

fn read_gguf_string(cursor: &mut Cursor<&[u8]>) -> Result<String, String> {
    let len = read_u64(cursor)? as usize;
    let pos = cursor.position() as usize;
    let data = cursor.get_ref();
    let end = pos
        .checked_add(len)
        .ok_or_else(|| "GGUF string 长度溢出".to_string())?;
    if end > data.len() {
        return Err("GGUF string 超出文件范围".to_string());
    }
    let bytes = data[pos..end].to_vec();
    cursor.set_position(end as u64);
    String::from_utf8(bytes).map_err(|e| format!("GGUF string 非 UTF-8：{}", e))
}

fn skip_gguf_bytes(cursor: &mut Cursor<&[u8]>, count: usize) -> Result<(), String> {
    let pos = cursor.position() as usize;
    let end = pos
        .checked_add(count)
        .ok_or_else(|| "GGUF 跳过字节长度溢出".to_string())?;
    if end > cursor.get_ref().len() {
        return Err("GGUF value 超出文件范围".to_string());
    }
    cursor.set_position(end as u64);
    Ok(())
}

fn gguf_scalar_size(value_type: u32) -> Option<usize> {
    match value_type {
        GGUF_TYPE_UINT8 | GGUF_TYPE_INT8 | GGUF_TYPE_BOOL => Some(1),
        GGUF_TYPE_UINT16 | GGUF_TYPE_INT16 => Some(2),
        GGUF_TYPE_UINT32 | GGUF_TYPE_INT32 | GGUF_TYPE_FLOAT32 => Some(4),
        GGUF_TYPE_UINT64 | GGUF_TYPE_INT64 | GGUF_TYPE_FLOAT64 => Some(8),
        _ => None,
    }
}

fn skip_gguf_value(cursor: &mut Cursor<&[u8]>, value_type: u32) -> Result<(), String> {
    if value_type == GGUF_TYPE_STRING {
        read_gguf_string(cursor).map(|_| ())
    } else if value_type == GGUF_TYPE_ARRAY {
        let element_type = read_u32(cursor)?;
        let len = read_u64(cursor)? as usize;
        if element_type == GGUF_TYPE_STRING {
            for _ in 0..len {
                read_gguf_string(cursor)?;
            }
            Ok(())
        } else if let Some(size) = gguf_scalar_size(element_type) {
            skip_gguf_bytes(
                cursor,
                len.checked_mul(size)
                    .ok_or_else(|| "GGUF array 长度溢出".to_string())?,
            )
        } else {
            Err(format!(
                "不支持的 GGUF array element type：{}",
                element_type
            ))
        }
    } else if let Some(size) = gguf_scalar_size(value_type) {
        skip_gguf_bytes(cursor, size)
    } else {
        Err(format!("不支持的 GGUF value type：{}", value_type))
    }
}

fn gguf_token_to_char(token: &str) -> Option<char> {
    if token.is_empty() || (token.starts_with('<') && token.ends_with('>')) {
        return None;
    }

    if token == "|" || token == "▁" {
        return Some(' ');
    }

    let mut chars = token.chars();
    let first = chars.next()?;
    if chars.next().is_none() {
        Some(first)
    } else {
        None
    }
}

fn build_char_vocab_from_tokens(tokens: &[String]) -> HashMap<char, usize> {
    let mut vocab = HashMap::new();
    for (idx, token) in tokens.iter().enumerate() {
        if let Some(ch) = gguf_token_to_char(token) {
            vocab.entry(ch).or_insert(idx);
        }
    }
    vocab
}

fn find_char_token_id(vocab: &HashMap<char, usize>, ch: char) -> Option<usize> {
    vocab.get(&ch).copied().or_else(|| {
        if ch.is_ascii_alphabetic() {
            vocab
                .get(&ch.to_ascii_lowercase())
                .or_else(|| vocab.get(&ch.to_ascii_uppercase()))
                .copied()
        } else {
            None
        }
    })
}

pub fn vocab(model_path: &Path) -> Result<HashMap<char, usize>, String> {
    let mut data = Vec::new();
    std::fs::File::open(model_path)
        .and_then(|f| f.take(8388608).read_to_end(&mut data))
        .map_err(|e| format!("读取 GGUF 模型失败 {}：{}", model_path.display(), e))?;
    let mut cursor = Cursor::new(data.as_slice());

    let mut magic = [0u8; 4];
    cursor
        .read_exact(&mut magic)
        .map_err(|e| format!("读取 GGUF magic 失败：{}", e))?;
    if &magic != b"GGUF" {
        return Err(format!("不是 GGUF 文件：{}", model_path.display()));
    }

    let _version = read_u32(&mut cursor)?;
    let _tensor_count = read_u64(&mut cursor)?;
    let metadata_count = read_u64(&mut cursor)?;

    for _ in 0..metadata_count {
        let key = read_gguf_string(&mut cursor)?;
        let value_type = read_u32(&mut cursor)?;

        if key == "tokenizer.ggml.tokens" {
            if value_type != GGUF_TYPE_ARRAY {
                return Err("tokenizer.ggml.tokens 不是 GGUF array".to_string());
            }
            let element_type = read_u32(&mut cursor)?;
            if element_type != GGUF_TYPE_STRING {
                return Err("tokenizer.ggml.tokens 不是 string array".to_string());
            }
            let len = read_u64(&mut cursor)? as usize;
            let mut tokens = Vec::with_capacity(len);
            for _ in 0..len {
                tokens.push(read_gguf_string(&mut cursor)?);
            }
            let vocab = build_char_vocab_from_tokens(&tokens);
            if vocab.is_empty() {
                return Err("GGUF tokenizer.ggml.tokens 未生成可用字符词表".to_string());
            }
            return Ok(vocab);
        }

        skip_gguf_value(&mut cursor, value_type)?;
    }

    Err(format!(
        "GGUF metadata 未找到 tokenizer.ggml.tokens：{}",
        model_path.display()
    ))
}

// CTC Viterbi path over alternating blanks and transcript characters.
pub fn words(
    text: &str,
    vocab: &HashMap<char, usize>,
    scores: &[f32],
    width: usize,
    blank: usize,
    start: f64,
    seconds: f64,
) -> Vec<serde_json::Value> {
    if width == 0 || blank >= width {
        return vec![];
    }
    let tokens: Vec<_> = text
        .chars()
        .filter_map(|c| {
            find_char_token_id(vocab, c)
                .filter(|&id| id < width && id != blank)
                .map(|id| (c, id))
        })
        .collect();
    let frames = scores.len() / width;
    if tokens.is_empty() || tokens.len() > frames || frames > 3000 {
        return vec![];
    }
    let mut labels = vec![blank];
    for &(_, id) in &tokens {
        labels.extend([id, blank])
    }
    let n = labels.len();
    let mut prev = vec![f32::NEG_INFINITY; n];
    prev[0] = 0.;
    let mut back = vec![0u8; n * frames];
    for (i, row) in scores.chunks_exact(width).enumerate() {
        let mut next = vec![f32::NEG_INFINITY; n];
        for j in 0..n {
            let mut k = j;
            if j > 0 && prev[j - 1] > prev[k] {
                k = j - 1
            }
            if j > 1 && labels[j] != blank && labels[j] != labels[j - 2] && prev[j - 2] > prev[k] {
                k = j - 2
            }
            next[j] = prev[k] + row[labels[j]];
            back[i * n + j] = (j - k) as u8;
        }
        prev = next;
    }
    let mut j = if prev[n - 1] > prev[n - 2] {
        n - 1
    } else {
        n - 2
    };
    if !prev[j].is_finite() {
        return vec![];
    }
    let mut spans = vec![(frames, 0); tokens.len()];
    for i in (0..frames).rev() {
        if j % 2 == 1 {
            let s = &mut spans[j / 2];
            s.0 = i;
            s.1 = s.1.max(i + 1)
        }
        j -= back[i * n + j] as usize
    }
    let mut result = vec![];
    let mut word = String::new();
    let mut a = 0;
    let mut b = 0;
    let time = |i: usize| ((start + seconds * i as f64 / frames as f64) * 1000.).round() as u64;
    for ((c, _), (left, right)) in tokens.into_iter().zip(spans).chain([((' ', 0), (0, 0))]) {
        if !c.is_ascii_alphanumeric() && !word.is_empty() {
            result.push(serde_json::json!({"text":word,"start_ms":time(a),"end_ms":time(b)}));
            word.clear()
        }
        if c.is_ascii_alphanumeric() {
            if word.is_empty() {
                a = left
            }
            word.push(c);
            b = right
        } else if !c.is_whitespace() {
            result.push(serde_json::json!({"text":c,"start_ms":time(left),"end_ms":time(right)}))
        }
    }
    result
}
#[test]
fn ordered_words() {
    let got = words(
        "Hi中",
        &HashMap::from([('h', 1), ('i', 2), ('中', 3)]),
        &[0., 1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1.],
        4,
        0,
        2.,
        3.,
    );
    assert_eq!(got[0]["text"], "Hi");
    assert_eq!(got[1]["start_ms"], 4000)
}
const GGUF_TYPE_UINT8: u32 = 0;
const GGUF_TYPE_INT8: u32 = 1;
const GGUF_TYPE_UINT16: u32 = 2;
const GGUF_TYPE_INT16: u32 = 3;
const GGUF_TYPE_UINT32: u32 = 4;
const GGUF_TYPE_INT32: u32 = 5;
const GGUF_TYPE_FLOAT32: u32 = 6;
const GGUF_TYPE_BOOL: u32 = 7;
const GGUF_TYPE_STRING: u32 = 8;
const GGUF_TYPE_ARRAY: u32 = 9;
const GGUF_TYPE_UINT64: u32 = 10;
const GGUF_TYPE_INT64: u32 = 11;
const GGUF_TYPE_FLOAT64: u32 = 12;
