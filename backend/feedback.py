"""Local feedback inbox: python -m backend.feedback [--show REFERENCE]."""
import argparse
from . import db

def main():
    parser = argparse.ArgumentParser(description='Review locally stored Wavecut feedback.')
    parser.add_argument('--show', help='Read one feedback reference in full')
    parser.add_argument('--limit', type=int, default=20)
    args = parser.parse_args()
    db.init()
    with db.connection() as con:
        if args.show:
            row = con.execute('SELECT * FROM feedback WHERE id=?', (args.show.upper(),)).fetchone()
            if not row:
                parser.exit(1, 'No feedback with that reference.\n')
            for key in ('id', 'category', 'tool', 'subject', 'email', 'message'):
                print(f'{key}: {row[key]}')
        else:
            rows = con.execute('SELECT id, category, tool, subject FROM feedback ORDER BY created DESC LIMIT ?', (min(100, max(1, args.limit)),)).fetchall()
            if not rows:
                print('No feedback yet.')
            for row in rows:
                print(f'{row["id"]} | {row["category"]} | {row["tool"]} | {row["subject"]}')

if __name__ == '__main__':
    main()
