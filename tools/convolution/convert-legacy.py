"""One-time conversion: python convert-legacy.py PATH_TO_MASTCAM_FOLDER.

Uses SciPy's standalone IDL reader (vendored with its MIT notice) and NumPy.
Normal app builds use the committed JSON and need neither Python nor IDL.
"""
import hashlib
import json
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).parent / 'sources'))
from idl_reader import readsav

source = Path(sys.argv[1])
result = {}
for file in sorted(source.glob('*.sav')):
    result[file.name] = {
        'sha256': hashlib.sha256(file.read_bytes()).hexdigest(),
        'variables': {key: value.ravel().tolist() for key, value in readsav(str(file)).items()},
    }
(Path(__file__).parent / 'sources' / 'legacy.json').write_text(json.dumps(result, indent=2))
print('Converted', len(result), 'IDL response files')
