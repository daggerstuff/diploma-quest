"""Throwaway RSA signers and genuine APK Signature Scheme v2 blocks for the release tests."""

import datetime
import hashlib
import struct

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.x509.oid import NameOID

V2_ID = 0x7109871A
PADDING_ID = 0x42726577
MAGIC = b"APK Sig Block 42"
RSA_SHA256 = 0x0103
RSA_SHA512 = 0x0104
_DIGESTS = {RSA_SHA256: ("sha256", hashes.SHA256), RSA_SHA512: ("sha512", hashes.SHA512)}
CHUNK = 1024 * 1024


class Signer:
    """A fresh RSA-3072 key with a self-signed certificate, so no key material is committed.

    The production identity is a 3072-bit key, so the fixtures must be large enough that the
    verifier's arithmetic matches production instead of accepting a toy size it would reject.
    """

    def __init__(self, common_name: str) -> None:
        self._key = rsa.generate_private_key(public_exponent=65537, key_size=3072)
        name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, common_name)])
        issued = datetime.datetime(2026, 1, 1)
        certificate = (
            x509.CertificateBuilder()
            .subject_name(name)
            .issuer_name(name)
            .public_key(self._key.public_key())
            .serial_number(1)
            .not_valid_before(issued)
            .not_valid_after(issued + datetime.timedelta(days=3650))
            .sign(self._key, hashes.SHA256())
        )
        self.certificate = certificate.public_bytes(serialization.Encoding.DER)
        self.public_key = self._key.public_key().public_bytes(
            serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo
        )
        self.pin = hashlib.sha256(self.certificate).hexdigest()

    def sign(self, message: bytes, hash_algorithm=None) -> bytes:
        return self._key.sign(message, padding.PKCS1v15(), hash_algorithm or hashes.SHA256())


def _length_prefixed(value: bytes) -> bytes:
    return struct.pack("<I", len(value)) + value


def _records(values: list[tuple[int, bytes]]) -> bytes:
    out = b""
    for identifier, payload in values:
        out += struct.pack("<II", 8 + len(payload), identifier)
        out += struct.pack("<I", len(payload)) + payload
    return out


def _chunked_digest(name: str, sections: list[bytes]) -> bytes:
    digests = []
    for section in sections:
        for at in range(0, len(section), CHUNK):
            chunk = section[at : at + CHUNK]
            digest = hashlib.new(name)
            digest.update(b"\xa5" + struct.pack("<I", len(chunk)) + chunk)
            digests.append(digest.digest())
    top = hashlib.new(name)
    top.update(b"\x5a" + struct.pack("<I", len(digests)))
    for digest in digests:
        top.update(digest)
    return top.digest()


def _apk(
    identity: Signer,
    key: Signer,
    payload: bytes,
    pad: bytes,
    algorithms,
    certificate_chain=(),
    corrupt=None,
) -> bytes:
    """Assemble an APK naming `identity` as the signer while `key` produces the signature."""
    central_directory = b"PK\x01\x02" + b"\x00" * 40
    block_start = len(payload)
    chain = [identity.certificate, *certificate_chain]

    def build(digests):
        signed_data = _length_prefixed(_records(list(digests.items())))
        certificates = b"".join(_length_prefixed(cert) for cert in chain)
        signed_data += _length_prefixed(certificates)
        signed_data += _length_prefixed(b"")
        signer_body = _length_prefixed(signed_data)
        records = []
        for algorithm in algorithms:
            signature = key.sign(signed_data, _DIGESTS[algorithm][1]())
            if algorithm == corrupt:
                # Same length, one bit different: a verifier that reads this record has to reject,
                # so the fixture can show which of several signatures the verifier chose.
                signature = signature[:-1] + bytes([signature[-1] ^ 0x01])
            records.append((algorithm, signature))
        signer_body += _length_prefixed(_records(records))
        signer_body += _length_prefixed(identity.public_key)
        pairs = struct.pack("<QI", 4 + len(_length_prefixed(_length_prefixed(signer_body))), V2_ID)
        pairs += _length_prefixed(_length_prefixed(signer_body))
        if pad:
            pairs += struct.pack("<QI", 4 + len(pad), PADDING_ID) + pad
        size = len(pairs) + 8 + 16
        return struct.pack("<Q", size) + pairs + struct.pack("<Q", size) + MAGIC

    def eocd(central_directory_offset: int) -> bytes:
        record = bytearray(b"PK\x05\x06" + b"\x00" * 8)
        record += struct.pack("<II", len(central_directory), central_directory_offset)
        return bytes(record) + b"\x00\x00"

    # A placeholder digest has the same length as the real one, so the block length is fixed
    # before the digest - which covers the EOCD - can be computed.
    zero = {algorithm: b"\x00" * hashlib.new(_DIGESTS[algorithm][0]).digest_size for algorithm in algorithms}
    block_length = len(build(zero))
    sections = [payload, central_directory, eocd(block_start)]
    digests = {algorithm: _chunked_digest(_DIGESTS[algorithm][0], sections) for algorithm in algorithms}
    block = build(digests)
    assert len(block) == block_length
    return payload + block + central_directory + eocd(block_start + len(block))


def signed_apk(
    signer: Signer,
    payload: bytes = b"payload\n",
    pad: bytes = b"",
    algorithms=(RSA_SHA256,),
    certificate_chain=(),
    corrupt=None,
) -> bytes:
    """Return an APK carrying a real v2 signature by `signer`, framed as apksigner frames it."""
    return _apk(signer, signer, payload, pad, tuple(algorithms), tuple(certificate_chain), corrupt)


def forged_apk(claimed: Signer, attacker: Signer, payload: bytes = b"payload\n") -> bytes:
    """Return an APK whose v2 block names `claimed` while `attacker` signed it without that key."""
    return _apk(claimed, attacker, payload, b"", (RSA_SHA256,))


PRODUCTION = Signer("Diploma Quest production test signer")
FOREIGN = Signer("foreign test signer")
