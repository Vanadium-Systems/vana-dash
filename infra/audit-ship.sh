#!/bin/sh
# E7: once a day, the previous day's audit trail leaves the VPS. auditd's log, plus the journal lines of
# sshd, sudo and su, go into one archive encrypted with age to a key whose private half is not on this
# server, then into an R2 bucket with a retention lock: whoever gets root here can neither read nor
# delete what was already sent. Runs as stefan (groups adm + systemd-journal), from cron.
# Needs: age, curl >= 7.75 (--aws-sigv4), ~/.config/vana/audit-r2.env (R2_AUDIT_KEY_ID, R2_AUDIT_SECRET,
# R2_AUDIT_BUCKET), and the R2 account id from the backend container. IPv4 on purpose: the R2 token is
# restricted to the server's IPv4 address and curl would otherwise go out over IPv6.
set -eu
AGE_RECIPIENT=age1cuulgy0thvfhu0adc6s4gcfdsy7rqk9dl4yzkv3axt82czulyq3sepqjgw
. "$HOME/.config/vana/audit-r2.env"
ACCOUNT_ID=$(docker exec vana-dash-backend-1 printenv R2_ACCOUNT_ID)
DAY=$(date -u -d yesterday +%F)
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

journalctl --since "$DAY 00:00:00" --until "$DAY 23:59:59" --utc --no-pager -o short-iso \
  _COMM=sshd _COMM=sshd-session _COMM=sudo _COMM=su > "$WORK/auth-$DAY.log" || true
# audit.log rotates by size, so take every file and let the reader filter by date.
cp /var/log/audit/audit.log* "$WORK/" 2>/dev/null || true
tar -C "$WORK" -czf - . | age -r "$AGE_RECIPIENT" > "$WORK.tar.gz.age"
trap 'rm -rf "$WORK" "$WORK.tar.gz.age"' EXIT

KEY="dash/$DAY-$(hostname).tar.gz.age"
curl -4 --fail --silent --show-error --max-time 120 \
  --aws-sigv4 "aws:amz:auto:s3" --user "$R2_AUDIT_KEY_ID:$R2_AUDIT_SECRET" \
  -H "x-amz-content-sha256: UNSIGNED-PAYLOAD" \
  --upload-file "$WORK.tar.gz.age" \
  "https://$ACCOUNT_ID.eu.r2.cloudflarestorage.com/$R2_AUDIT_BUCKET/$KEY"
echo "$(date -u +%FT%TZ) sent $KEY ($(stat -c %s "$WORK.tar.gz.age") bytes)"
