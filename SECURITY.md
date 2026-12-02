# Security

Keyring's promise is that we can't read what's in your groups. If you find anything that breaks that, or any other security problem, please tell us privately first.

**How to report:** use GitHub's private vulnerability reporting on this repository (the **Security** tab → **Report a vulnerability**). Please include steps to reproduce.

**In scope:** the encryption and key handling (`src/sync/`), the storage API (`worker/`), anything that would let someone read, change or delete a group without its link, anything that sends data we say we don't send, and the QR tool sending anything off your device.

**Out of scope:** someone who already has a group's full link being able to open it (that's how sharing works), and denial of service.

We'll reply as soon as we can, fix confirmed issues quickly, and credit you if you'd like.
