"""Verify that an APK carries an APK Signature Scheme v2 signature from one pinned certificate.

Scope: v2 only (minSdk 24+ always emits it), SHA-256/SHA-512 content digests, RSA PKCS#1 v1.5
signer keys. Every parse is length-checked and every failure raises Bad, so a caller that treats
Bad as fatal rejects an APK it cannot fully prove. The module is standard library only: the
release host that validates a candidate has no third-party Python packages.
"""

import hashlib
import struct
import sys

MAGIC = b"APK Sig Block 42"
V2_ID = 0x7109871A
EOCD = b"PK\x05\x06"
CHUNK = 1024 * 1024

# Algorithm ID -> (digest name, DigestInfo prefix of the PKCS#1 v1.5 encoded message).
RSA_ALGS = {
    0x0103: (
        "sha256",
        bytes.fromhex("3031300d060960864801650304020105000420"),
    ),
    0x0104: (
        "sha512",
        bytes.fromhex("3051300d060960864801650304020305000440"),
    ),
}


class Bad(Exception):
    pass


def u32(buf, off):
    if off + 4 > len(buf):
        raise Bad("truncated 32-bit field")
    return struct.unpack_from("<I", buf, off)[0]


def u64(buf, off):
    if off + 8 > len(buf):
        raise Bad("truncated 64-bit field")
    return struct.unpack_from("<Q", buf, off)[0]


def lp(buf, off):
    """Plain length-prefixed field: returns (payload, end offset)."""
    size = u32(buf, off)
    end = off + 4 + size
    if end > len(buf):
        raise Bad("length-prefixed field overruns its parent")
    return buf[off + 4 : end], end


def entries(buf):
    """Return [(id, payload)] for apksigner's [u32 size][u32 id][u32 len][payload] records.

    size counts the id plus the length prefix and payload; keep this framing exactly as measured
    on a signed release, because the signed data is parsed with it on both sides of the signature.
    The inner payload length must fill the record exactly, so a record can never lend bytes to
    its neighbour.
    """
    out = []
    off = 0
    while off < len(buf):
        size = u32(buf, off)
        if size < 8:
            raise Bad("v2 record is shorter than its id and length")
        end = off + 4 + size
        if end > len(buf):
            raise Bad("v2 record overruns its parent")
        record = buf[off + 4 : end]
        payload_size = u32(record, 4)
        if payload_size != len(record) - 8:
            raise Bad("v2 record payload does not consume its record")
        out.append((u32(record, 0), record[8:]))
        off = end
    return out


def find_eocd(data):
    """Locate the end-of-central-directory record, allowing the magic inside a ZIP comment.

    Candidates are accepted only when the fixed header fits and the declared comment ends
    exactly at end of file, so a magic byte string inside the comment cannot open the door to
    a truncated or reshaped archive.
    """
    start = max(0, len(data) - 65557)
    pos = len(data)
    while True:
        at = data.rfind(EOCD, start, pos)
        if at < 0:
            raise Bad("no end-of-central-directory record")
        if at + 22 <= len(data):
            comment = struct.unpack_from("<H", data, at + 20)[0]
            if at + 22 + comment == len(data):
                return at
        pos = at


def signing_block(data):
    eocd = find_eocd(data)
    cd_size = u32(data, eocd + 12)
    cd_off = u32(data, eocd + 16)
    if cd_off + cd_size != eocd:
        raise Bad("central directory does not end at the end-of-central-directory record")
    if cd_off < 32 or data[cd_off - 16 : cd_off] != MAGIC:
        raise Bad("no APK Signing Block before the central directory")
    footer = u64(data, cd_off - 24)
    start = cd_off - footer - 8
    if start < 0 or u64(data, start) != footer:
        raise Bad("APK Signing Block size fields disagree")
    return {"start": start, "end": cd_off, "pairs": data[start + 8 : cd_off - 24]}


def v2_value(pairs):
    off = 0
    while off < len(pairs):
        size = u64(pairs, off)
        end = off + 8 + size
        if end > len(pairs) or size < 4:
            raise Bad("APK Signing Block pair overruns the block")
        if u32(pairs, off + 8) == V2_ID:
            return pairs[off + 12 : end]
        off = end
    raise Bad("APK Signing Block carries no v2 signature")


def content_digest(data, block, hash_name):
    """Chunked digest over the APK with the central directory offset pointing at the new block."""
    eocd = find_eocd(data)
    tail = bytearray(data[eocd:])
    if len(tail) < 20:
        raise Bad("end-of-central-directory record is truncated")
    struct.pack_into("<I", tail, 16, block["start"])
    sections = [
        data[: block["start"]],
        data[block["end"] : eocd],
        bytes(tail),
    ]
    digests = []
    for section in sections:
        for at in range(0, len(section), CHUNK):
            chunk = section[at : at + CHUNK]
            digest = hashlib.new(hash_name)
            digest.update(b"\xa5" + struct.pack("<I", len(chunk)) + chunk)
            digests.append(digest.digest())
    top = hashlib.new(hash_name)
    top.update(b"\x5a" + struct.pack("<I", len(digests)))
    for digest in digests:
        top.update(digest)
    return top.digest()


def der_tlv(buf, off):
    if off + 2 > len(buf):
        raise Bad("certificate is truncated")
    tag = buf[off]
    size = buf[off + 1]
    body = off + 2
    if size & 0x80:
        count = size & 0x7F
        if count == 0 or count > 4 or body + count > len(buf):
            raise Bad("certificate uses an unsupported length encoding")
        size = int.from_bytes(buf[body : body + count], "big")
        body += count
    end = body + size
    if end > len(buf):
        raise Bad("certificate element overruns the certificate")
    return tag, body, end


def der_child(buf, off):
    tag, body, end = der_tlv(buf, off)
    return tag, body, end, end


def subject_public_key_info(cert):
    """Return the raw DER bytes of the certificate's subjectPublicKeyInfo."""
    tag, body, end = der_tlv(cert, 0)
    if tag != 0x30 or end != len(cert):
        raise Bad("certificate is not a DER sequence")
    tag, tbs, tbs_end = der_tlv(cert, body)
    if tag != 0x30:
        raise Bad("certificate carries no tbsCertificate")
    off = tbs
    tag, body, _, nxt = der_child(cert, off)
    if tag == 0xA0:
        off = nxt
    for _ in range(5):
        _, _, _, off = der_child(cert, off)
    tag, spki, spki_end = der_tlv(cert, off)
    if tag != 0x30:
        raise Bad("certificate carries no subjectPublicKeyInfo")
    return cert[off:spki_end]


def rsa_public_key(cert):
    """Return (modulus, exponent) for the RSA key of a DER certificate."""
    return spki_key(subject_public_key_info(cert))


def spki_key(spki):
    """Return (modulus, exponent) from a DER SubjectPublicKeyInfo."""
    tag, body, end = der_tlv(spki, 0)
    if tag != 0x30 or end != len(spki):
        raise Bad("public key is not a DER sequence")
    tag, algorithm, algorithm_end = der_tlv(spki, body)
    if tag != 0x30:
        raise Bad("subjectPublicKeyInfo carries no algorithm")
    tag, oid, oid_end = der_tlv(spki, algorithm)
    if tag != 0x06 or spki[oid:oid_end] != bytes.fromhex("2a864886f70d010101"):
        raise Bad("certificate public key is not RSA")
    next_at = oid_end
    tag, _, params_end = der_tlv(spki, next_at)
    if tag == 0x05:
        next_at = params_end
    tag, bits, bits_end = der_tlv(spki, next_at)
    if tag != 0x03 or bits >= bits_end:
        raise Bad("subjectPublicKeyInfo carries no public key")
    tag, key, key_end = der_tlv(spki, bits + 1)
    if tag != 0x30:
        raise Bad("RSA public key is not a sequence")
    tag, modulus_body, modulus_end = der_tlv(spki, key)
    if tag != 0x02:
        raise Bad("RSA public key carries no modulus")
    tag, exponent_body, exponent_end = der_tlv(spki, modulus_end)
    if tag != 0x02:
        raise Bad("RSA public key carries no exponent")
    modulus = int.from_bytes(spki[modulus_body:modulus_end], "big")
    exponent = int.from_bytes(spki[exponent_body:exponent_end], "big")
    # An attacker picks the certificate that ends up here, so the key is parsed before any
    # trust decision and the exponentiation must be bounded: no oversized modulus, no even
    # or enormous exponent.
    if modulus.bit_length() > 8192 or modulus.bit_length() < 1024:
        raise Bad("RSA modulus is outside the supported range")
    if exponent < 3 or exponent & 1 == 0 or exponent.bit_length() > 32:
        raise Bad("RSA exponent is outside the supported range")
    return modulus, exponent


def rsa_pkcs1_verify(cert, hash_name, prefix, message, signature):
    modulus, exponent = rsa_public_key(cert)
    width = (modulus.bit_length() + 7) // 8
    if len(signature) != width:
        raise Bad("signature length does not match the signer key")
    value = int.from_bytes(signature, "big")
    if value >= modulus:
        raise Bad("signature is not smaller than the signer modulus")
    encoded = pow(value, exponent, modulus).to_bytes(width, "big")
    digest = hashlib.new(hash_name, message).digest()
    info = prefix + digest
    if width < len(info) + 11:
        raise Bad("signer modulus is too small for its digest")
    expected = b"\x00\x01" + b"\xff" * (width - len(info) - 3) + b"\x00" + info
    return encoded == expected


# Android orders the digest list strongest first; the verifier below picks the strongest
# (largest digest) supported algorithm, which is the same selection.
_STRENGTH = {0x0103: 256, 0x0104: 512}


def verify_signer(data, block, signer, digest_cache):
    """Return the signer certificate when this signer proves the whole APK."""
    signed_raw, off = lp(signer, 0)
    signatures_raw, off = lp(signer, off)
    public_key, _ = lp(signer, off)
    fields = []
    at = 0
    while at < len(signed_raw):
        value, at = lp(signed_raw, at)
        fields.append(value)
    if len(fields) < 2:
        raise Bad("v2 signed data carries no digests and certificates")
    digests_raw = fields[0]
    certificates_raw = fields[1]

    digests = entries(digests_raw)
    signatures = entries(signatures_raw)
    digest_ids = [algorithm for algorithm, _ in digests]
    signature_ids = [algorithm for algorithm, _ in signatures]
    # The two lists must name the same algorithms in the same order, without repeats.
    if digest_ids != signature_ids:
        raise Bad("v2 signature algorithms do not match the digest algorithms")
    if len(set(digest_ids)) != len(digest_ids):
        raise Bad("v2 signed data lists a digest algorithm more than once")

    digests = dict(digests)
    signatures = dict(signatures)
    supported = {algorithm: digest for algorithm, digest in digests.items() if algorithm in RSA_ALGS}
    if not supported:
        raise Bad("v2 signatures use no supported algorithm")
    for algorithm, digest in supported.items():
        hash_name = RSA_ALGS[algorithm][0]
        if hash_name not in digest_cache:
            digest_cache[hash_name] = content_digest(data, block, hash_name)
        if digest_cache[hash_name] != digest:
            raise Bad("v2 content digest does not cover this APK")

    certificates = []
    at = 0
    while at < len(certificates_raw):
        value, at = lp(certificates_raw, at)
        certificates.append(value)
    if not certificates:
        raise Bad("v2 signer carries no certificate")
    # APK Signature Scheme v2 permits a certificate chain; the first certificate identifies
    # the signer and signs, the rest are its issuers.
    signer_certificate = certificates[0]

    strongest = max(supported, key=lambda algorithm: _STRENGTH[algorithm])
    hash_name, prefix = RSA_ALGS[strongest]
    if not rsa_pkcs1_verify(signer_certificate, hash_name, prefix, signed_raw, signatures[strongest]):
        raise Bad("v2 signature does not verify over signed data")
    if not public_key:
        raise Bad("v2 signer carries no public key")
    if public_key != subject_public_key_info(signer_certificate):
        raise Bad("v2 public key does not match the signer certificate")
    return signer_certificate


def verify_bytes(data, pinned):
    """Return the SHA-256 of the accepted signer certificate, or raise Bad."""
    block = signing_block(data)
    sequence, _ = lp(v2_value(block["pairs"]), 0)
    signers = []
    at = 0
    while at < len(sequence):
        value, at = lp(sequence, at)
        signers.append(value)
    if not signers:
        raise Bad("v2 block carries no signer")
    wanted = pinned.strip().lower()
    accepted = []
    other = []
    digest_cache = {}
    for signer in signers:
        certificate = verify_signer(data, block, signer, digest_cache)
        fingerprint = hashlib.sha256(certificate).hexdigest()
        if fingerprint == wanted:
            accepted.append(fingerprint)
        else:
            other.append(fingerprint)
    if accepted:
        return accepted[0]
    raise Bad("APK signer %s is not the pinned certificate %s" % (",".join(other) or "none", wanted))


def verify(path, pinned):
    with open(path, "rb") as handle:
        return verify_bytes(handle.read(), pinned)


def main(argv):
    if len(argv) != 3:
        print("usage: verify_apk_signature.py <apk> <pinned-certificate-sha256>")
        return 2
    try:
        fingerprint = verify(argv[1], argv[2])
    except Bad as failure:
        print("REJECT %s" % failure)
        return 1
    except OSError as failure:
        print("REJECT cannot read the APK: %s" % failure)
        return 1
    print("ACCEPT signer_certificate_sha256=%s" % fingerprint)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
