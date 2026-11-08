//! Hashes of a file for the developer toolbox: MD5, SHA-1, SHA-256, SHA-384, SHA-512 and CRC-32
//! computed in one reading, by blocks, so that an ISO image or a NuGet package never sits whole
//! in memory. The text of a hash is lower-case hexadecimal; the UI compares and copies it.

use std::io::Read;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

use md5::Md5;
use serde::{Deserialize, Serialize};
use sha1::Sha1;
use sha2::{Digest, Sha256, Sha384, Sha512};

use crate::error::{Error, ErrorCode};

/// An algorithm, named as the UI names it (`SHA-256`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum HashAlgorithm {
    #[serde(rename = "MD5")]
    Md5,
    #[serde(rename = "SHA-1")]
    Sha1,
    #[serde(rename = "SHA-256")]
    Sha256,
    #[serde(rename = "SHA-384")]
    Sha384,
    #[serde(rename = "SHA-512")]
    Sha512,
    #[serde(rename = "CRC32")]
    Crc32,
}

/// The hashes of a file, and its size in bytes.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileHashes {
    pub size: u64,
    /// Algorithm and lower-case hexadecimal digest, in the order asked.
    pub hashes: Vec<(HashAlgorithm, String)>,
}

enum Hasher {
    Md5(Md5),
    Sha1(Sha1),
    Sha256(Sha256),
    Sha384(Sha384),
    Sha512(Sha512),
    Crc32(crc32fast::Hasher),
}

impl Hasher {
    fn new(algorithm: HashAlgorithm) -> Self {
        match algorithm {
            HashAlgorithm::Md5 => Self::Md5(Md5::new()),
            HashAlgorithm::Sha1 => Self::Sha1(Sha1::new()),
            HashAlgorithm::Sha256 => Self::Sha256(Sha256::new()),
            HashAlgorithm::Sha384 => Self::Sha384(Sha384::new()),
            HashAlgorithm::Sha512 => Self::Sha512(Sha512::new()),
            HashAlgorithm::Crc32 => Self::Crc32(crc32fast::Hasher::new()),
        }
    }

    fn update(&mut self, data: &[u8]) {
        match self {
            Self::Md5(h) => h.update(data),
            Self::Sha1(h) => h.update(data),
            Self::Sha256(h) => h.update(data),
            Self::Sha384(h) => h.update(data),
            Self::Sha512(h) => h.update(data),
            Self::Crc32(h) => h.update(data),
        }
    }

    fn finish(self) -> String {
        let bytes: Vec<u8> = match self {
            Self::Md5(h) => h.finalize().to_vec(),
            Self::Sha1(h) => h.finalize().to_vec(),
            Self::Sha256(h) => h.finalize().to_vec(),
            Self::Sha384(h) => h.finalize().to_vec(),
            Self::Sha512(h) => h.finalize().to_vec(),
            Self::Crc32(h) => h.finalize().to_be_bytes().to_vec(),
        };
        bytes.iter().map(|b| format!("{b:02x}")).collect()
    }
}

/// Hashes the bytes of a reader with every algorithm asked, stopping when `cancel` is set.
pub fn hash_reader(
    mut reader: impl Read,
    algorithms: &[HashAlgorithm],
    cancel: Option<&AtomicBool>,
) -> Result<FileHashes, Error> {
    let mut hashers: Vec<(HashAlgorithm, Hasher)> =
        algorithms.iter().map(|&a| (a, Hasher::new(a))).collect();
    let mut buffer = vec![0u8; 1 << 20];
    let mut size = 0u64;
    loop {
        if cancel.is_some_and(|c| c.load(Ordering::Relaxed)) {
            return Err(Error::new(ErrorCode::Cancelled));
        }
        let read = match reader.read(&mut buffer) {
            Ok(0) => break,
            Ok(n) => n,
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(e) => return Err(Error::from(e)),
        };
        size += read as u64;
        for (_, hasher) in &mut hashers {
            hasher.update(&buffer[..read]);
        }
    }
    Ok(FileHashes {
        size,
        hashes: hashers.into_iter().map(|(a, h)| (a, h.finish())).collect(),
    })
}

/// Hashes a file.
pub fn hash_file(
    path: &Path,
    algorithms: &[HashAlgorithm],
    cancel: Option<&AtomicBool>,
) -> Result<FileHashes, Error> {
    let file = std::fs::File::open(path)
        .map_err(|e| Error::from(e).subject(path.display().to_string()))?;
    hash_reader(std::io::BufReader::new(file), algorithms, cancel)
        .map_err(|e| e.subject(path.display().to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL: [HashAlgorithm; 6] = [
        HashAlgorithm::Md5,
        HashAlgorithm::Sha1,
        HashAlgorithm::Sha256,
        HashAlgorithm::Sha384,
        HashAlgorithm::Sha512,
        HashAlgorithm::Crc32,
    ];

    #[test]
    fn hashes_with_every_algorithm_in_one_reading() {
        let result = hash_reader(&b"abc"[..], &ALL, None).unwrap();
        assert_eq!(result.size, 3);
        let get = |a| {
            result
                .hashes
                .iter()
                .find(|(x, _)| *x == a)
                .map(|(_, h)| h.as_str())
                .unwrap()
        };
        assert_eq!(get(HashAlgorithm::Md5), "900150983cd24fb0d6963f7d28e17f72");
        assert_eq!(
            get(HashAlgorithm::Sha1),
            "a9993e364706816aba3e25717850c26c9cd0d89d"
        );
        assert_eq!(
            get(HashAlgorithm::Sha256),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(get(HashAlgorithm::Sha512).len(), 128);
        assert_eq!(get(HashAlgorithm::Crc32), "352441c2");
        let crc = hash_reader(&b"123456789"[..], &[HashAlgorithm::Crc32], None).unwrap();
        assert_eq!(crc.hashes[0].1, "cbf43926");
    }

    #[test]
    fn reads_files_by_blocks_and_stops_when_cancelled() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("big.bin");
        std::fs::write(&path, vec![7u8; 3 * (1 << 20) + 5]).unwrap();
        let result = hash_file(&path, &[HashAlgorithm::Sha256], None).unwrap();
        assert_eq!(result.size, 3 * (1 << 20) + 5);
        let cancel = AtomicBool::new(true);
        assert_eq!(
            hash_file(&path, &[HashAlgorithm::Md5], Some(&cancel))
                .unwrap_err()
                .code,
            ErrorCode::Cancelled
        );
        assert_eq!(
            hash_file(&temp.path().join("none"), &ALL, None)
                .unwrap_err()
                .code,
            ErrorCode::NotFound
        );
    }
}
