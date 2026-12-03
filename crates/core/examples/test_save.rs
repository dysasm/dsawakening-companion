//! Write the synthetic test save (see `dsa_core::testing`).
//!
//! `cargo run -p dsa-core --example test_save -- <directory>` prints the save's path.

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let directory = std::env::args()
        .nth(1)
        .ok_or("usage: test_save <directory>")?;
    let path = dsa_core::testing::write_test_save(std::path::Path::new(&directory))?;
    println!("{}", path.display());
    Ok(())
}
