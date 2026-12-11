// Local stdin/stdout interface to the SHRINCSnet BDK reference signer.
use std::io::{self, Read};
use bdk_shrincs::{sign, verify, SecretKey};

fn main() {
    let mut input = Vec::new();
    io::stdin().read_to_end(&mut input).unwrap();
    assert_eq!(input.len(), 115);
    let key = SecretKey::from_bytes(input[..82].try_into().unwrap()).unwrap();
    let message = &input[82..114];
    let counter = match input[114] { 0 => None, 1 => Some(0), _ => panic!("invalid mode") };
    let signature = sign(message, &[], &key, counter, None).unwrap();
    assert!(verify(message, &signature, &[], &key.public_key()));
    use std::io::Write;
    io::stdout().write_all(&signature).unwrap();
}
