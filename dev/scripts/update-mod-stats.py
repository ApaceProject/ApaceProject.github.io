#!/usr/bin/env python3
"""Regenerates mod-stats.json for the Apace site — run by the
site-stats workflow (.github/workflows/site-stats.yml).

Sums the download counts of every Apace-Creator-Mod release asset into
one number the mod page shows next to the Releases link. The page
itself never talks to the GitHub API (anonymous calls rate-limit at
60/h per IP — the mistake that froze the contributor cards once); this
script runs with the workflow token, roughly hourly. API hiccups keep
the previous file rather than zeroing the counter."""
import json
import os
import sys
import urllib.request

ORG = 'ApaceProject'
REPO = 'Apace-Creator-Mod'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'mod-stats.json')
TOKEN = os.environ.get('GITHUB_TOKEN', '').strip()


def main():
    if not TOKEN:
        print('GITHUB_TOKEN is required (anonymous calls are what froze this data once)')
        return 1

    req = urllib.request.Request(
        f'https://api.github.com/repos/{ORG}/{REPO}/releases?per_page=100',
        headers={
            'Authorization': f'token {TOKEN}',
            'Accept': 'application/vnd.github+json',
            'User-Agent': 'apace-site-stats-refresh',
        },
    )
    with urllib.request.urlopen(req) as res:
        releases = json.load(res)

    # Releases are sorted newest-first, so the first tag is the latest version;
    # its body is the changelog the mod page's "What's new" tab renders.
    stats = {
        'downloads': sum(asset.get('download_count', 0) for r in releases for asset in r.get('assets', [])),
        'version': releases[0]['tag_name'] if releases else '',
        'notes': (releases[0].get('body') or '') if releases else '',
    }
    with open(OUT, 'w', encoding='utf-8') as handle:
        json.dump(stats, handle, indent=2, ensure_ascii=False)
        handle.write('\n')
    print(f"mod-stats.json: {stats['downloads']} downloads, latest {stats['version'] or 'none'}")
    return 0


if __name__ == '__main__':
    sys.exit(main())
