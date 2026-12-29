"""Encrypts the brochure PDFs into vault/. The repository and the asset host only ever hold the encrypted files.

usage: seal-brochures.py PDF_FOLDER KEY_FOLDER NAME=PUBLIC_KEY_BASE64 ...
Each file key is wrapped for every named environment. The matching private key is the BROCHURE_KEY secret there.
KEY_FOLDER keeps the plain file keys, outside the repository, so another environment can be added later.
"""
import base64, hashlib, json, os, pathlib, sys
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

FILES = {
    "the-riyasat-sankalp": "The-Riyasat-Sankalp-Brochure.pdf",
    "riyasat-bliss": "Riyasat-Bliss-Brochure.pdf",
    "riyasat-royalcrest": "Riyasat-Royalcrest-Brochure.pdf",
    "riyasat-montera": "Riyasat-Montera-Brochure.pdf",
    "happy-greenova-city": "Happy-Greenova-City-Brochure.pdf",
}
root = pathlib.Path(__file__).resolve().parent.parent
pdfs, keep = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
publics = {n: serialization.load_der_public_key(base64.b64decode(k)) for n, k in (a.split("=", 1) for a in sys.argv[3:])}
keys_file = root / "vault" / "keys.json"
wrapped = json.loads(keys_file.read_text()) if keys_file.exists() else {}
oaep = padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None)
listing = {}
for slug, name in FILES.items():
    data = (pdfs / name).read_bytes(); assert data[:5] == b"%PDF-", name
    digest = hashlib.sha256(data).hexdigest(); kept = keep / f"{slug}.json"; old = json.loads(kept.read_text()) if kept.exists() else {}
    if old.get("sha") != digest:
        old = {"sha": digest, "key": base64.b64encode(os.urandom(32)).decode()}; iv = os.urandom(12)
        # The slug is sealed in with the file, so one project's file cannot be opened as another's.
        (root / "vault" / f"{slug}.bin").write_bytes(iv + AESGCM(base64.b64decode(old["key"])).encrypt(iv, data, slug.encode())); kept.write_text(json.dumps(old))
    for n, pub in publics.items(): wrapped.setdefault(n, {})[slug] = base64.b64encode(pub.encrypt(base64.b64decode(old["key"]), oaep)).decode()
    listing[slug] = {"file": name, "size": len(data)}
keys_file.write_text(json.dumps(wrapped, indent=1) + "\n")
print(json.dumps(listing, indent=4))
