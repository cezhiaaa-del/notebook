#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""通用推送： python3 push.py 远端路径=本地路径 [更多...] --msg "消息"
一次提交，只触发一次构建。
"""
import base64
import json
import os
import sys
import urllib.error
import urllib.request

def _load_token():
    candidates = [
        '/tmp/.ghtok',
        os.path.join(os.path.dirname(os.path.abspath(__file__)), '.ghtoken'),
        '/sdcard/Download/nb/.ghtoken',
    ]
    for path in candidates:
        if os.path.exists(path):
            with open(path, encoding='utf-8') as f:
                value = f.read().strip()
            if value:
                return value
    raise SystemExit(
        '未找到 GitHub token：依次尝试了\n  '
        + '\n  '.join(candidates)
        + '\n请把 token 放到上述任一文件（内容仅 token 本身）。'
    )

TOKEN = _load_token()
OWNER, REPO, BRANCH = 'cezhiaaa-del', 'notebook', 'main'
API = 'https://api.github.com/repos/%s/%s' % (OWNER, REPO)
ROOT = '/sdcard/Download/nb/'


def call(method, url, payload=None):
    body = json.dumps(payload).encode() if payload is not None else None
    r = urllib.request.Request(url, data=body, method=method)
    r.add_header('Authorization', 'Bearer ' + TOKEN)
    r.add_header('Accept', 'application/vnd.github+json')
    r.add_header('Content-Type', 'application/json')
    r.add_header('User-Agent', 'lunelay-push')
    try:
        with urllib.request.urlopen(r, timeout=120) as resp:
            return json.loads(resp.read().decode())
    except urllib.error.HTTPError as e:
        print('HTTP', e.code, method, url)
        print(e.read().decode()[:600])
        raise


def main():
    args = sys.argv[1:]
    msg = 'update'
    pairs = []
    i = 0
    while i < len(args):
        a = args[i]
        if a == '--msg':
            msg = args[i + 1]
            i += 2
            continue
        if '=' in a:
            remote, local = a.split('=', 1)
            if not os.path.isabs(local):
                local = os.path.join(ROOT, local)
            pairs.append((remote, local))
        i += 1
    if not pairs:
        print('nothing to push')
        return

    head = call('GET', API + '/git/ref/heads/' + BRANCH)['object']['sha']
    base_tree = call('GET', API + '/git/commits/' + head)['tree']['sha']
    tree = []
    for remote, local in pairs:
        with open(local, 'rb') as f:
            content = f.read()
        blob = call('POST', API + '/git/blobs', {
            'content': base64.b64encode(content).decode(), 'encoding': 'base64'})
        tree.append({'path': remote, 'mode': '100644', 'type': 'blob', 'sha': blob['sha']})
        print('  %-28s %8d B  %s' % (remote, len(content), blob['sha'][:8]))
    nt = call('POST', API + '/git/trees', {'base_tree': base_tree, 'tree': tree})
    nc = call('POST', API + '/git/commits', {'message': msg, 'tree': nt['sha'], 'parents': [head]})
    call('PATCH', API + '/git/refs/heads/' + BRANCH, {'sha': nc['sha']})
    print('PUSHED', nc['sha'])


if __name__ == '__main__':
    main()