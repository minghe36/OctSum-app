//! Negotiated little-endian f32 frames following a small JSON control line.
use serde_json::Value;
use std::io::{BufRead, Write};

pub const MAX_BYTES: usize = 256 * 1024 * 1024;

pub struct Response {
    pub envelope: Value,
    pub floats: Option<Vec<f32>>,
}

pub fn byte_len(count: usize) -> Result<usize, String> {
    count
        .checked_mul(4)
        .filter(|&bytes| bytes > 0 && bytes <= MAX_BYTES)
        .ok_or_else(|| "invalid_f32_frame_size".to_owned())
}

pub fn write_pcm(output: &mut impl Write, pcm: &[f32]) -> Result<(), String> {
    let bytes = byte_len(pcm.len())?;
    #[cfg(target_endian = "little")]
    {
        // f32 storage is initialized and has exactly four bytes per sample.
        let raw = unsafe { std::slice::from_raw_parts(pcm.as_ptr().cast::<u8>(), bytes) };
        output.write_all(raw).map_err(|e| e.to_string())
    }
    #[cfg(target_endian = "big")]
    {
        let _ = bytes;
        for value in pcm {
            output
                .write_all(&value.to_le_bytes())
                .map_err(|e| e.to_string())?;
        }
        Ok(())
    }
}

pub fn read_response(reader: &mut impl BufRead) -> Result<Option<Response>, String> {
    let mut line = String::new();
    if reader.read_line(&mut line).map_err(|e| e.to_string())? == 0 {
        return Ok(None);
    }
    let envelope: Value = serde_json::from_str(&line).map_err(|e| e.to_string())?;
    let floats = if envelope["ok"] == true && envelope["result"].get("logits_f32le_bytes").is_some()
    {
        let bytes = envelope["result"]["logits_f32le_bytes"]
            .as_u64()
            .and_then(|n| usize::try_from(n).ok())
            .filter(|&n| n > 0 && n <= MAX_BYTES && n % 4 == 0)
            .ok_or("invalid_f32_frame_size")?;
        let frames = envelope["result"]["frames"]
            .as_u64()
            .ok_or("invalid_ctc_shape")?;
        let vocab = envelope["result"]["vocab"]
            .as_u64()
            .ok_or("invalid_ctc_shape")?;
        if frames == 0
            || vocab == 0
            || frames.checked_mul(vocab).and_then(|n| n.checked_mul(4)) != Some(bytes as u64)
        {
            return Err("invalid_ctc_shape".into());
        }
        let mut values = vec![0.0f32; bytes / 4];
        // Every bit pattern is a valid f32, and Vec<f32> guarantees alignment.
        let raw =
            unsafe { std::slice::from_raw_parts_mut(values.as_mut_ptr().cast::<u8>(), bytes) };
        reader.read_exact(raw).map_err(|e| e.to_string())?;
        #[cfg(target_endian = "big")]
        for value in &mut values {
            *value = f32::from_le_bytes(value.to_ne_bytes());
        }
        if values.iter().any(|value| !value.is_finite()) {
            return Err("nonfinite_logits".into());
        }
        Some(values)
    } else {
        None
    };
    Ok(Some(Response { envelope, floats }))
}
