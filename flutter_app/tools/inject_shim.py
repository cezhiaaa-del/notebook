import sys
html_path, js_path = sys.argv[1], sys.argv[2]
html = open(html_path, encoding='utf-8').read()
if 'lunelayShim' in html:
    print('shim already injected')
    sys.exit(0)
js = open(js_path, encoding='utf-8').read()
tag = '<script>\n' + js + '\n</script>\n'
if '</head>' not in html:
    raise SystemExit('no </head> in index.html')
html = html.replace('</head>', tag + '</head>', 1)
open(html_path, 'w', encoding='utf-8').write(html)
print('shim injected at', html_path)
