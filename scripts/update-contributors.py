#!/usr/bin/env python3
"""Regenerates contributors.json for the Apace site — run by the
contributors workflow (.github/workflows/contributors.yml).

Fetches the contributor lists of every ApaceProject repository with an
authenticated token (the workflow's GITHUB_TOKEN): anonymous API calls
rate-limit at 60/h per IP, and the site's visitors burned that long ago
— which is why the browser-side fetch used to freeze on stale data.
Aggregates per user across repos and writes exactly the shape
contributors.js renders. A missing/renamed repo contributes nothing; an
API hiccup keeps the previous file — the workflow only commits on
change, and the site never asks GitHub anything at runtime again."""
import json
import os
import sys
import urllib.request

ORG = 'ApaceProject'
REPOS = ['Apace', 'Apace-Launcher', 'Apace-Creator-Mod', 'ApaceProject.github.io']
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'contributors.json')
TOKEN = os.environ.get('GITHUB_TOKEN', '')


def fetch_repo(repo):
    req = urllib.request.Request(
        f'https://api.github.com/repos/{ORG}/{repo}/contributors?per_page=100',
        headers={
            'Authorization': f'token {TOKEN}',
            'Accept': 'application/vnd.github+json',
            'User-Agent': 'apace-contributors-refresh',
        },
    )
    with urllib.request.urlopen(req) as res:
        if res.status == 404:
            return []
        return json.load(res)


def main():
    token = TOKEN.strip()
    if token == '':
        print('GITHUB_TOKEN is required (anonymous calls are what broke this section once)')
        return 1

    totals = {}
    failures = 0
    for repo in REPOS:
        try:
            for user in fetch_repo(repo):
                if not isinstance(user, dict) or not isinstance(user.get('login'), str):
                    continue
                entry = totals.setdefault(user['login'], {
                    'login': user['login'],
                    'avatar_url': user.get('avatar_url', ''),
                    'html_url': user.get('html_url', ''),
                    'contributions': 0,
                })
                entry['contributions'] += int(user.get('contributions') or 0)
        except Exception as error:  # one repo's hiccup must not sink the rest
            print(f'warn: {repo}: {error}')
            failures += 1

    if not totals:
        print('error: no contributor data from any repository — keeping the previous file')
        return 1

    users = sorted(totals.values(), key=lambda u: u['contributions'], reverse=True)
    with open(OUT, 'w', encoding='utf-8') as handle:
        json.dump(users, handle, indent=2, ensure_ascii=False)
        handle.write('\n')
    print(f'contributors.json: {len(users)} users, {failures} repo failure(s)')
    return 0


if __name__ == '__main__':
    sys.exit(main())
