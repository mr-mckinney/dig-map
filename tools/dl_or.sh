#!/bin/bash
# downloads OR Series I djvu text from archive.org (rootrich scans)
out=/mnt/project-files/civil-war-camps/or_text
for v in $(cat /mnt/project-files/civil-war-camps/scripts/or_ids.txt); do
  id="warofrebellion${v}rootrich"
  f="$out/s1_${v}.txt"
  [ -s "$f" ] && continue
  curl -sSL -m 300 --retry 2 -o "$f" "https://archive.org/download/$id/${id}_djvu.txt" || echo "FAIL $id"
  echo "$id $(stat -c %s "$f" 2>/dev/null)"
  sleep 2
done
echo DONE
