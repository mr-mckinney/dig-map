#!/bin/bash
# downloads OR Series I djvu text from archive.org (rootrich scans)
# usage: tools/dl_or.sh [folder]   then: python3 tools/clean_or.py --text-dir <folder>
here=$(cd "$(dirname "$0")" && pwd)
out=${1:-/mnt/project-files/civil-war-camps/or_text}
mkdir -p "$out"
for v in $(cat "$here/or_ids.txt"); do
  id="warofrebellion${v}rootrich"
  f="$out/s1_${v}.txt"
  [ -s "$f" ] && continue
  curl -fsSL -m 300 --retry 2 -o "$f" "https://archive.org/download/$id/${id}_djvu.txt" || echo "FAIL $id"
  echo "$id $(stat -c %s "$f" 2>/dev/null)"
  sleep 2
done
echo DONE
