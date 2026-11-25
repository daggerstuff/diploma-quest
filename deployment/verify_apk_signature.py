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
        payload, _ = lp(buf, off + 8)
        out.append((u32(buf, off + 4), payload))
        off = end
    return out


def find_eocd(data):
    start = max(0, len(data) - 65557)
    at = data.rfind(EOCD, start)
    if at < 0:
        raise Bad("no end-of-central-directory record")
    return at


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


def rsa_public_key(cert):
    """Return (modulus, exponent) for the RSA key of a DER certificate."""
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
    return spki_key(cert[off:spki_end])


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
    if modulus <= 0 or exponent <= 0:
        raise Bad("RSA public key is degenerate")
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


def verify_signer(data, block, signer):
    """Return the signer certificate when this signer proves the whole APK, else None."""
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

    offered = {algorithm: digest for algorithm, digest in entries(digests_raw)}
    supported = [
        (algorithm, digest) for algorithm, digest in offered.items() if algorithm in RSA_ALGS
    ]
    if not supported:
        raise Bad("v2 signatures use no supported algorithm")
    for algorithm, digest in supported:
        hash_name, _ = RSA_ALGS[algorithm]
        if content_digest(data, block, hash_name) != digest:
            raise Bad("v2 content digest does not cover this APK")

    certificates = []
    at = 0
    while at < len(certificates_raw):
        value, at = lp(certificates_raw, at)
        certificates.append(value)
    if not certificates:
        raise Bad("v2 signer carries no certificate")
    if len(certificates) > 1:
        raise Bad("v2 signer carries more than one certificate")

    verified = []
    for algorithm, signature in entries(signatures_raw):
        if algorithm not in offered:
            continue
        hash_name, prefix = RSA_ALGS.get(algorithm, (None, None))
        if hash_name is None:
            continue
        if rsa_pkcs1_verify(certificates[0], hash_name, prefix, signed_raw, signature):
            verified.append(algorithm)
    if not verified:
        raise Bad("v2 signature does not verify over signed data")
    if public_key != b"" and spki_key(public_key) != rsa_public_key(certificates[0]):
        raise Bad("v2 public key does not match the signer certificate")
    return certificates[0]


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
    for signer in signers:
        certificate = verify_signer(data, block, signer)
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
    print("ACCEPT signer_certificate_sha256=%s" % fingerprint)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
