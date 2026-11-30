/// Splits a byte stream into UTF-8 lines without breaking multi-byte characters across chunks.
#[derive(Default)]
pub struct LineBuffer {
    pending: Vec<u8>,
}

impl LineBuffer {
    pub fn push(&mut self, bytes: &[u8]) -> Vec<String> {
        self.pending.extend_from_slice(bytes);
        let mut lines = Vec::new();
        while let Some(pos) = self.pending.iter().position(|b| *b == b'\n') {
            let line: Vec<u8> = self.pending.drain(..=pos).collect();
            lines.push(
                String::from_utf8_lossy(&line[..line.len() - 1])
                    .trim_end_matches('\r')
                    .to_string(),
            );
        }
        lines
    }

    pub fn finish(&mut self) -> Option<String> {
        if self.pending.is_empty() {
            return None;
        }
        let rest = String::from_utf8_lossy(&std::mem::take(&mut self.pending)).to_string();
        Some(rest)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_lines_across_chunks_and_multibyte() {
        let mut b = LineBuffer::default();
        let bytes = "héllo\nwor".as_bytes();
        assert_eq!(b.push(&bytes[..2]), Vec::<String>::new()); // splits the 'é'
        assert_eq!(b.push(&bytes[2..]), vec!["héllo".to_string()]);
        assert_eq!(b.push(b"ld\r\n"), vec!["world".to_string()]);
        assert!(b.finish().is_none());
        b.push(b"tail");
        assert_eq!(b.finish().as_deref(), Some("tail"));
    }
}
