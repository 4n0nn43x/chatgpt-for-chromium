"""Interactive one-file handoff using the KDE file dialog."""
from pathlib import Path
import subprocess

def choose():
    try:
        result = subprocess.run(
            ['/usr/bin/kdialog', '--title', 'Chatgpt for Chromium — Sélectionner un document à envoyer',
             '--getopenfilename', str(Path.home()), '*.pdf *.docx *.png *.jpg *.jpeg *.txt *.csv'],
            capture_output=True, text=True, timeout=90)
    except subprocess.TimeoutExpired as exc:
        raise ValueError('File selection timed out') from exc
    if result.returncode or not result.stdout.strip():
        raise ValueError('File selection cancelled')
    path = Path(result.stdout.rstrip('\n'))
    if not path.is_absolute() or path.is_symlink():
        raise ValueError('Select a regular local document')
    return path
