#!/usr/bin/env python3
"""Check the color palette's contrast, from the tokens in a book's stylesheet.

    bookkit contrast [stylesheet]

The stylesheet is the one named, or the book's src/styles/book.css, or, for a book that uses the
engine's stylesheet, that one (run it on a built site's assets/book.css to include the theme).

Text tones (ink, the secondary and muted inks, the figure inks, every figure series, callout
label, and code-highlight tone) must reach 4.5:1 on every surface they are set on (the page and
the two raised surfaces, and the figure paper and panel). Rules and control edges must reach
3:1 on the page. Each theme is checked separately. Exit status 1 when any pair fails.
"""
import os
import re
import sys

KIT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
OWN = os.path.join('src', 'styles', 'book.css')
CSS = open(sys.argv[1] if len(sys.argv) > 1 else OWN if os.path.exists(OWN) else os.path.join(KIT, 'styles', 'book.css')).read()

TEXT = ['ink', 'ink-2', 'ink-3', 'accent', 'accent-ink', 'fig-ink', 'fig-ink-2', 'fig-ink-3',
        'fig-c1', 'fig-c2', 'fig-c3', 'fig-c4', 'fig-c5', 'fig-c6', 'fig-c7', 'fig-c8',
        'fig-good', 'fig-warn', 'fig-bad', 'c-def', 'c-thm', 'c-ex', 'c-exr', 'c-der', 'c-note',
        'c-aside', 'c-pit', 'c-key', 'c-frontier',
        'hl-kw', 'hl-str', 'hl-num', 'hl-com', 'hl-fn', 'hl-built']
SURFACES = ['bg', 'bg-2', 'bg-3', 'fig-paper', 'fig-panel']
EDGES = ['fig-rule']


def tokens(block):
    return {k: v.lower() for k, v in re.findall(r'--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\b', block)}


def light():
    t = {}
    for m in re.finditer(r'(?m)^:root\s*\{(.*?)\n\}', CSS, re.S):
        t.update(tokens(m.group(1)))
    for m in re.finditer(r'^:root\s*\{([^}]*)\}', CSS, re.M):
        t.update(tokens(m.group(1)))
    return t


def dark(base):
    t = dict(base)
    for m in re.finditer(r':root\[data-theme="dark"\]\s*\{([^}]*)\}', CSS):
        t.update(tokens(m.group(1)))
    return t


def luminance(hexcolor):
    def channel(c):
        c = c / 255
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = (int(hexcolor[i:i + 2], 16) for i in (1, 3, 5))
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)


def ratio(a, b):
    la, lb = sorted((luminance(a), luminance(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


def check(name, t):
    failures = []
    for fg in TEXT:
        for bg in SURFACES:
            if fg in t and bg in t:
                r = ratio(t[fg], t[bg])
                if r < 4.5:
                    failures.append(f'{name}: --{fg} {t[fg]} on --{bg} {t[bg]} is {r:.2f}:1 (needs 4.5)')
    for e in EDGES:
        if e in t and 'bg' in t:
            r = ratio(t[e], t['bg'])
            if r < 3:
                failures.append(f'{name}: --{e} {t[e]} on --bg {t["bg"]} is {r:.2f}:1 (needs 3)')
    return failures


def main():
    lt = light()
    dk = dark(lt)
    failures = check('light', lt) + check('dark', dk)
    pairs = sum(1 for fg in TEXT for bg in SURFACES if fg in lt and bg in lt)
    print(f'checked {pairs} text pairs and {len(EDGES)} edge per theme; {len(failures)} below threshold')
    for f in failures:
        print('  ' + f)
    sys.exit(1 if failures else 0)


if __name__ == '__main__':
    main()
