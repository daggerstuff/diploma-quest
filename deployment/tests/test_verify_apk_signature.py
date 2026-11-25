import importlib.util
import struct
from pathlib import Path

import pytest

from apk_fixture import FOREIGN, PRODUCTION, signed_apk

MODULE_PATH = Path(__file__).resolve().parents[1] / "verify_apk_signature.py"
_spec = importlib.util.spec_from_file_location("verify_apk_signature", MODULE_PATH)
assert _spec is not None and _spec.loader is not None
verifier = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(verifier)


def test_accepts_a_genuine_signature_from_the_pinned_certificate() -> None:
    apk = signed_apk(PRODUCTION)

    assert verifier.verify_bytes(apk, PRODUCTION.pin) == PRODUCTION.pin


def test_accepts_the_pinned_certificate_among_padding_pairs() -> None:
    apk = signed_apk(PRODUCTION, pad=b"\x00" * 4096)

    assert verifier.verify_bytes(apk, PRODUCTION.pin.upper()) == PRODUCTION.pin


def test_rejects_a_signer_that_is_not_the_pinned_certificate() -> None:
    apk = signed_apk(FOREIGN)

    with pytest.raises(verifier.Bad, match="is not the pinned certificate"):
        verifier.verify_bytes(apk, PRODUCTION.pin)


def test_rejects_a_payload_the_digest_does_not_cover() -> None:
    apk = signed_apk(PRODUCTION)
    tampered = b"payload!" + apk[len(b"payload\n") :]

    with pytest.raises(verifier.Bad, match="content digest does not cover this APK"):
        verifier.verify_bytes(tampered, PRODUCTION.pin)


def test_rejects_a_flipped_byte_inside_the_signing_block() -> None:
    apk = signed_apk(PRODUCTION)
    block = verifier.signing_block(apk)
    at = block["start"] + 8 + len(apk) // 100
    tampered = apk[:at] + bytes([apk[at] ^ 0x40]) + apk[at + 1 :]

    with pytest.raises(verifier.Bad):
        verifier.verify_bytes(tampered, PRODUCTION.pin)


def test_rejects_a_truncated_apk() -> None:
    with pytest.raises(verifier.Bad, match="no end-of-central-directory record"):
        verifier.verify_bytes(signed_apk(PRODUCTION)[:-64], PRODUCTION.pin)


def test_rejects_an_apk_whose_signing_block_was_stripped() -> None:
    apk = signed_apk(PRODUCTION)
    block = verifier.signing_block(apk)
    stripped = bytearray(apk[: block["start"]] + apk[block["end"] :])
    eocd = verifier.find_eocd(stripped)
    struct.pack_into("<I", stripped, eocd + 16, block["start"])

    with pytest.raises(verifier.Bad, match="no APK Signing Block"):
        verifier.verify_bytes(bytes(stripped), PRODUCTION.pin)


def test_main_reports_accept_and_reject_for_the_cli(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    apk = tmp_path / "release.apk"
    apk.write_bytes(signed_apk(PRODUCTION))

    assert verifier.main(["verify_apk_signature.py", str(apk), PRODUCTION.pin]) == 0
    assert "ACCEPT signer_certificate_sha256=" + PRODUCTION.pin in capsys.readouterr().out
    assert verifier.main(["verify_apk_signature.py", str(apk), FOREIGN.pin]) == 1
    assert capsys.readouterr().out.startswith("REJECT ")


def test_accepts_a_certificate_chain() -> None:
    apk = signed_apk(PRODUCTION, certificate_chain=[FOREIGN.certificate])

    assert verifier.verify_bytes(apk, PRODUCTION.pin) == PRODUCTION.pin


def test_accepts_a_dual_signed_apk_whose_sha512_signature_is_intact() -> None:
    from apk_fixture import RSA_SHA256, RSA_SHA512

    # The SHA-256 signature is broken on purpose: a verifier that reads the first record, or the
    # weakest algorithm, rejects this APK, so accepting it shows the SHA-512 signature was used.
    apk = signed_apk(PRODUCTION, algorithms=(RSA_SHA256, RSA_SHA512), corrupt=RSA_SHA256)

    assert verifier.verify_bytes(apk, PRODUCTION.pin) == PRODUCTION.pin


def test_rejects_a_dual_signed_apk_whose_sha512_signature_is_broken() -> None:
    from apk_fixture import RSA_SHA256, RSA_SHA512

    apk = signed_apk(PRODUCTION, algorithms=(RSA_SHA256, RSA_SHA512), corrupt=RSA_SHA512)

    with pytest.raises(verifier.Bad, match="signature does not verify over signed data"):
        verifier.verify_bytes(apk, PRODUCTION.pin)


def test_accepts_an_eocd_behind_a_comment_carrying_the_magic() -> None:
    apk = signed_apk(PRODUCTION)
    eocd = verifier.find_eocd(apk)
    real = apk[eocd:eocd + 20] + struct.pack("<H", len(b"PK\x05\x06")) + b"PK\x05\x06"

    assert verifier.find_eocd(apk[:eocd] + real) == eocd


def test_entries_rejects_a_record_whose_payload_does_not_fill_it() -> None:
    record = struct.pack("<I", 10) + struct.pack("<I", 0x0103) + struct.pack("<I", 3) + b"ab"

    with pytest.raises(verifier.Bad, match="does not consume"):
        verifier.entries(record)


def test_main_reports_an_unreadable_file_as_a_rejection(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    missing = tmp_path / "missing.apk"

    assert verifier.main(["verify_apk_signature.py", str(missing), PRODUCTION.pin]) == 1
    assert capsys.readouterr().out.startswith("REJECT cannot read the APK")
