# books/·pdf/ 폴더의 파일 목록을 _files.json으로 만듦 (HANAI Books가 GitHub API 없이 목록을 읽게)
import json, os, time
for d in ('books', 'pdf'):
    if not os.path.isdir(d): continue
    files = []
    for n in sorted(os.listdir(d)):
        p = os.path.join(d, n)
        if os.path.isfile(p) and n != '_files.json':
            files.append({'name': n, 'size': os.path.getsize(p)})
    with open(os.path.join(d, '_files.json'), 'w', encoding='utf-8') as f:
        json.dump({'updated': int(time.time() * 1000), 'files': files}, f, ensure_ascii=False, indent=0)
    print(d, len(files))
