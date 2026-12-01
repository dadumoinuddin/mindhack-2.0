"""
MindHack 2.0 - Administrator Account Setup CLI
==============================================
Securely creates or resets an administrator account.
Passwords are encrypted using Werkzeug's secure hashing.
"""

import sys
import getpass
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from werkzeug.security import generate_password_hash
from server import init_db

DB_PATH = Path(__file__).resolve().parent / "data" / "registrations.db"

def create_or_update_admin(email, password, full_name="System Administrator", role="superadmin"):
    init_db()  # Ensure database tables exist
    if not email or "@" not in email:
        print("❌ Error: Invalid email address.")
        return False

    if not password or len(password) < 6:
        print("❌ Error: Password must be at least 6 characters.")
        return False

    password_hash = generate_password_hash(password)
    now_iso = datetime.now(timezone.utc).isoformat()

    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()

    # Check if admin already exists
    cursor.execute("SELECT id FROM admins WHERE LOWER(email) = ?", (email.lower(),))
    existing = cursor.fetchone()

    if existing:
        cursor.execute("""
            UPDATE admins
            SET password_hash = ?, full_name = ?, role = ?, failed_login_attempts = 0, locked_until = NULL
            WHERE id = ?
        """, (password_hash, full_name, role, existing[0]))
        print(f"✔ Administrator account '{email}' updated with new credentials.")
    else:
        cursor.execute("""
            INSERT INTO admins (email, password_hash, full_name, role, created_at)
            VALUES (?, ?, ?, ?, ?)
        """, (email.lower(), password_hash, full_name, role, now_iso))
        print(f"✔ Administrator account '{email}' created successfully.")

    conn.commit()
    conn.close()
    return True

if __name__ == "__main__":
    print("=" * 60)
    print("  MindHack 2.0 - Admin Account Initialisation")
    print("=" * 60)

    # Support command line args: python create_admin.py <email> <password> [name]
    if len(sys.argv) >= 3:
        email = sys.argv[1].strip()
        pwd = sys.argv[2].strip()
        name = sys.argv[3].strip() if len(sys.argv) > 3 else "Administrator"
    else:
        try:
            email = input("Admin Email: ").strip()
            name = input("Admin Full Name (default: Administrator): ").strip() or "Administrator"
            pwd = getpass.getpass("Admin Password: ").strip()
            pwd_confirm = getpass.getpass("Confirm Password: ").strip()
            if pwd != pwd_confirm:
                print("❌ Passwords do not match. Aborting.")
                sys.exit(1)
        except (KeyboardInterrupt, EOFError):
            print("\nAborted.")
            sys.exit(1)

    if create_or_update_admin(email, pwd, name):
        print("\n🎉 You can now log in at: http://localhost:5000/admin/login")
    else:
        sys.exit(1)
