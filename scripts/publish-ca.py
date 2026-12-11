"""Publish the SatGlyph official CA using the operator's signed-in GitHub CLI."""
import argparse
import base64
import json
import subprocess

REPO = 'repos/cianmanrun/SHRINCS/contents/official-ca.json'
BRANCH = 'live-ca'
ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'


def validate(address):
    if len(address) not in range(32, 45) or any(ch not in ALPHABET for ch in address):
        raise ValueError('Expected a Solana mint address.')
    value = 0
    for ch in address:
        value = value * 58 + ALPHABET.index(ch)
    leading = len(address) - len(address.lstrip('1'))
    if leading + (value.bit_length() + 7) // 8 != 32:
        raise ValueError('Expected a 32-byte Solana address.')


def publish(address):
    current = json.loads(subprocess.check_output(['gh', 'api', REPO + '?ref=' + BRANCH]))
    previous = json.loads(base64.b64decode(current['content']))['ca']
    if previous == address:
        print('Already published:', address or 'TBA')
        return
    content = json.dumps({'ca': address}, indent=2) + '\n'
    update = {'message': 'Update SatGlyph official CA', 'branch': BRANCH,
              'sha': current['sha'], 'content': base64.b64encode(content.encode()).decode()}
    result = subprocess.run(['gh', 'api', '--method', 'PUT', REPO, '--input', '-'],
                            input=json.dumps(update), text=True, capture_output=True)
    if result.returncode:
        raise SystemExit(result.stderr.strip())
    print('Published', address or 'TBA', 'at', json.loads(result.stdout)['commit']['sha'])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument('address', nargs='?')
    group.add_argument('--clear', action='store_true', help='Restore the TBA placeholder.')
    args = parser.parse_args()
    if not args.clear:
        try:
            validate(args.address)
        except ValueError as error:
            parser.error(str(error))
    publish('' if args.clear else args.address)
