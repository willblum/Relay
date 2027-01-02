"""Apply the account migration once to the configured Supabase project."""

from pathlib import Path
import memory

if __name__ == "__main__":
    with memory.connect() as db:
        if db.execute("select to_regnamespace('relay_accounts')").fetchone()[0]:
            print("Relay accounts already installed")
        else:
            migration = (
                Path(__file__).parent
                / "supabase/migrations/20270102165204_account_isolation.sql"
            )
            db.execute(migration.read_text(encoding="utf-8-sig"))
            print("Installed account tables and policies")
