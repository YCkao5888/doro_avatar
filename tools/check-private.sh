#!/bin/sh
# 檢查要公開的內容裡有沒有個資或機密。只印出位置與種類，不印出內容，因為公開 repo 的 CI 紀錄任何人都看得到。
#   sh tools/check-private.sh             目前與已 git add 的檔案
#   sh tools/check-private.sh --history   所有分支與標籤的歷史、commit 訊息、作者信箱（公開之前跑一次）
# 自己的私人字詞（公司名、本名、專案代號…）一行一個寫在 .git/info/private-words，這個檔案不會被上傳。
cd "$(git rev-parse --show-toplevel)" || exit 2
found="$(mktemp)"; trap 'rm -f "$found"' EXIT
words="$(git rev-parse --git-common-dir)/info/private-words"

EMAIL='[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+\.)+[A-Za-z]{2,}'
EMAIL_OK='@(.*\.)?example\.(com|org|net)$|@users\.noreply\.github\.com$|^noreply@|^git@github\.com$|@[0-9.]+x\.png$'
PHONE='(^|[^0-9.])(09[0-9]{2}-?[0-9]{3}-?[0-9]{3}|\+886-?9[0-9]{2}-?[0-9]{3}-?[0-9]{3})($|[^0-9])'
ADDRESS='(^|[^0-9.])(192\.168|172\.(1[6-9]|2[0-9]|3[01])|10\.[0-9]{1,3})\.[0-9]{1,3}\.[0-9]{1,3}($|[^0-9.])'
HOME_DIR='([A-Za-z]:[\\/]+Users[\\/]+|/Users/|/home/)[A-Za-z0-9._-]+'
HOME_OK='[\\/](Public|runner|user|name)$'
# made-up values in the tests of older versions
ADDRESS_OK='10\.0\.0\.9'
SECRET_OK='https://example\.com/'
export EMAIL_OK HOME_OK ADDRESS_OK SECRET_OK
SECRET='-----BEGIN [A-Z ]*PRIVATE KEY|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|AIza[A-Za-z0-9_-]{30,}|xox[abprs]-[A-Za-z0-9-]{10,}|/private-[0-9a-f]{16,}|(password|passwd|secret|token|api_?key)["'"'"']?[ ]*[:=][ ]*["'"'"'][^"'"'"'$ ]{12,}["'"'"']'
FILES='(^|/)(\.env(\..+)?|id_(rsa|ed25519|ecdsa)[^/]*|settings\.local\.json|private-words|assistant/(settings|todo|notes|focus|state)\.json[^/]*)$|\.(pem|key|pfx|p12|ics|log|sqlite|db)$'
NAMES='EMAIL PHONE ADDRESS HOME_DIR SECRET'
label() { case $1 in EMAIL) echo 電子郵件;; PHONE) echo 手機號碼;; ADDRESS) echo 內部網路位址;; HOME_DIR) echo 使用者資料夾路徑;; SECRET) echo 金鑰或密碼;; esac; }
# lines "place<TAB>match" -> lines "place<TAB>kind"
keep() { case $1 in EMAIL) awk -F'\t' '$2 !~ ENVIRON["EMAIL_OK"]';; HOME_DIR) awk -F'\t' '$2 !~ ENVIRON["HOME_OK"]';; ADDRESS) awk -F'\t' '$2 !~ ENVIRON["ADDRESS_OK"]';; SECRET) awk -F'\t' '$2 !~ ENVIRON["SECRET_OK"]';; *) cat;; esac | cut -f1 | sort -u | sed "s/\$/	$(label "$1")/"; }

if [ "$1" = --history ]; then
  [ "$(git rev-list --all --count)" -gt 0 ] || { echo '沒有歷史可以檢查。'; exit 2; }
  for k in $NAMES; do
    eval "p=\$$k"
    # added lines and messages, each with the commit it belongs to
    git log --all --no-color --format='commit %h%n%B' -p -- . ':!packages/vendor' ':!*package-lock.json' |
      LC_ALL=C grep -aiE -e '^commit [0-9a-f]+$' -e "$p" | LC_ALL=C grep -av '^-' |
      LC_ALL=C awk '/^commit [0-9a-f]+$/ { c = $2; next } { print c "\t" $0 }' |
      while IFS="$(printf '\t')" read -r c line; do printf '%s\n' "$line" | LC_ALL=C grep -aoiE -e "$p" | sed "s/^/$c	/"; done | keep "$k" >> "$found"
  done
  git log --all --format='%h%x09%ae%n%h%x09%ce' | awk -F'\t' '$2 !~ ENVIRON["EMAIL_OK"] { print $1 "\t作者信箱" }' | sort -u >> "$found"
  git for-each-ref refs/tags --format='%(refname:short)	%(taggeremail)' | tr -d '<>' | awk -F'\t' '$2 != "" && $2 !~ ENVIRON["EMAIL_OK"] { print $1 "\t標籤作者信箱" }' >> "$found"
  git log --all --name-only --format= | sort -u | grep -iE "$FILES" | sed 's/$/	不該上傳的檔案/' >> "$found"
  if [ -s "$words" ]; then
    grep -v '^[[:space:]]*$' "$words" | while IFS= read -r w; do git log --all -i --format='%h	私人字詞' --regexp-ignore-case -G"$(printf '%s' "$w" | sed 's/[][\.*^$+?(){}|]/\\&/g')" -- . ':!packages/vendor'; done | sort -u >> "$found"
  fi
else
  for k in $NAMES; do
    eval "p=\$$k"
    git grep --cached -nIoiE -e "$p" -- . ':!packages/vendor' ':!*package-lock.json' ':!tools/check-private.sh' | sed -E 's/^([^:]+:[0-9]+):/\1	/' | keep "$k" >> "$found"
  done
  git ls-files --cached | grep -iE "$FILES" | sed 's/$/	不該上傳的檔案/' >> "$found"
  if [ -s "$words" ]; then
    grep -v '^[[:space:]]*$' "$words" > "$found.words"; git grep --cached -nIiF -f "$found.words" -- . ':!packages/vendor' | cut -d: -f1,2 | sort -u | sed 's/$/	私人字詞/' >> "$found"; rm -f "$found.words"
  fi
fi

if [ -s "$found" ]; then
  echo '發現可能的個資或機密（位置、種類）：'; cat "$found"
  echo '請移除，或改用 example.com、192.0.2.x 這類範例值。規範見 CONTRIBUTING.md。'
  exit 1
fi
echo '沒有發現個資或機密。'
