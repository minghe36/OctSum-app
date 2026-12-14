use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone, Default)]
pub struct Args {
    pub words: Vec<String>,
    pub values: BTreeMap<String, String>,
    pub flags: BTreeSet<String>,
}
impl Args {
    pub fn parse(args: impl IntoIterator<Item = String>) -> Result<Self, String> {
        let mut out = Self::default();
        let mut args = args.into_iter();
        while let Some(arg) = args.next() {
            if arg == "--" {
                out.words.extend(args);
                break;
            }
            let arg = match arg.as_str() {
                "-h" => "--help".to_owned(),
                "-v" => "--version".to_owned(),
                _ => arg,
            };
            if !arg.starts_with("--") {
                out.words.push(arg);
                continue;
            }
            let (key, inline) = arg[2..]
                .split_once('=')
                .map_or((&arg[2..], None), |(k, v)| (k, Some(v)));
            if ["help", "version", "json", "stdin", "wait", "dry-run"].contains(&key) {
                if inline.is_some() {
                    return Err(super::error("arguments", &arg));
                }
                out.flags.insert(key.into());
            } else if ["workspace", "lang", "model", "language", "action"].contains(&key) {
                let value = inline
                    .map(str::to_owned)
                    .or_else(|| args.next())
                    .filter(|v| !v.is_empty() && !v.starts_with("--"))
                    .ok_or_else(|| super::error("arguments", &arg))?;
                if out.values.insert(key.into(), value).is_some() {
                    return Err(super::error("arguments", &arg));
                }
            } else {
                return Err(super::error("arguments", &arg));
            }
        }
        Ok(out)
    }
    pub fn flag(&self, key: &str) -> bool {
        self.flags.contains(key)
    }
    pub fn value(&self, key: &str) -> Option<&str> {
        self.values.get(key).map(String::as_str)
    }
    pub fn command(&self) -> &str {
        self.words.first().map(String::as_str).unwrap_or("")
    }
    pub fn subcommand(&self) -> &str {
        self.words.get(1).map(String::as_str).unwrap_or("")
    }
}
