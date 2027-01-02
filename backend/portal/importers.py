"""Read the shortlist and the college's payment list from CSV or Excel files.

Column names are matched loosely ("Payment ID", "payment_id", "Transaction Id"
all work), because the college export format isn't under our control.
"""

import csv
import io
import re
from decimal import Decimal, InvalidOperation

from .security import ApiError

MAX_ROWS = 5000


def _norm(header) -> str:
    return re.sub(r"[^a-z0-9]", "", str(header or "").lower())


def read_table(upload) -> list[dict]:
    """Return rows as {normalised_header: str_value} from a .csv or .xlsx upload."""
    if upload is None:
        raise ApiError("Choose a file to upload.")
    name = (upload.name or "").lower()
    if upload.size > 3 * 1024 * 1024:
        raise ApiError("File is too large (max 3 MB).")
    raw = upload.read()
    if name.endswith(".xlsx"):
        rows = _read_xlsx(raw)
    elif name.endswith(".csv") or name.endswith(".txt"):
        rows = _read_csv(raw)
    else:
        raise ApiError("Upload a .csv or .xlsx file.")
    if len(rows) > MAX_ROWS:
        raise ApiError(f"Too many rows (max {MAX_ROWS}).")
    return rows


def _read_csv(raw: bytes) -> list[dict]:
    for enc in ("utf-8-sig", "cp1252"):
        try:
            text = raw.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    else:
        raise ApiError("Couldn't read the file's text encoding. Save it as CSV UTF-8.")
    sample = text[:4096]
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",;\t")
    except csv.Error:
        dialect = csv.excel
    reader = csv.reader(io.StringIO(text), dialect)
    return _rows_from_matrix(list(reader))


def _read_xlsx(raw: bytes) -> list[dict]:
    from openpyxl import load_workbook

    try:
        wb = load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
    except Exception:
        raise ApiError("Couldn't open that Excel file.")
    ws = wb.worksheets[0]
    matrix = []
    for i, row in enumerate(ws.iter_rows(values_only=True)):
        if i > MAX_ROWS + 50:
            break
        matrix.append(["" if v is None else str(v) for v in row])
    wb.close()
    return _rows_from_matrix(matrix)


def _rows_from_matrix(matrix: list[list[str]]) -> list[dict]:
    # Skip leading title rows: the header is the first row with 2+ filled cells.
    start = next((i for i, r in enumerate(matrix) if sum(1 for c in r if str(c).strip()) >= 2), None)
    if start is None:
        raise ApiError("The file looks empty.")
    headers = [_norm(h) for h in matrix[start]]
    rows = []
    for r in matrix[start + 1 :]:
        if not any(str(c).strip() for c in r):
            continue
        rows.append({headers[i]: str(r[i]).strip() for i in range(min(len(headers), len(r))) if headers[i]})
    return rows


def pick(row: dict, *candidates: str, avoid: tuple[str, ...] = ()) -> str:
    """First non-empty value whose header equals one of the candidates; failing
    that, whose header contains a (long enough) candidate. Headers starting with
    anything in `avoid` are never used by the loose match ("teamname" ≠ "name")."""
    for cand in candidates:
        if row.get(cand):
            return row[cand]
    for cand in candidates:
        if len(cand) < 5:
            continue
        for key, value in row.items():
            if value and cand in key and not key.startswith(avoid):
                return value
    return ""


# ── College payment list ───────────────────────────────────────────────
def parse_amount(value: str) -> Decimal | None:
    cleaned = re.sub(r"[^0-9.]", "", value or "")
    if not cleaned:
        return None
    try:
        return Decimal(cleaned).quantize(Decimal("0.01"))
    except InvalidOperation:
        return None


def receipt_rows(rows: list[dict]) -> tuple[list[dict], list[str]]:
    out, errors, seen = [], [], set()
    for n, row in enumerate(rows, start=2):
        pid = pick(row, "paymentid", "transactionid", "txnid", "razorpaypaymentid", "referenceno", "referencenumber", "utr", "id")
        pid = pid.replace(" ", "")
        if not pid:
            errors.append(f"Row {n}: no payment / transaction ID, skipped.")
            continue
        if len(pid) > 40:
            errors.append(f"Row {n}: ID '{pid[:20]}…' is too long, skipped.")
            continue
        if pid in seen:
            errors.append(f"Row {n}: duplicate ID {pid} in this file, skipped.")
            continue
        seen.add(pid)
        amount = parse_amount(pick(row, "amount", "amountpaid", "paidamount", "totalamount"))
        if amount is not None and "paise" in " ".join(row.keys()):
            amount = (amount / 100).quantize(Decimal("0.01"))
        out.append(
            {
                "payment_id": pid,
                "amount_inr": amount,
                "status": pick(row, "status", "paymentstatus")[:30],
                "payer_name": pick(row, "name", "customername", "payername", "studentname", avoid=("team",))[:120],
                "email": pick(row, "email", "emailid", "customeremail")[:254].lower(),
                "phone": re.sub(r"\D", "", pick(row, "phone", "contact", "mobile", "customercontact", "phonenumber"))[-15:],
                "paid_at": pick(row, "createdat", "date", "paidat", "paymentdate", "transactiondate")[:40],
                "extra": {k: v[:200] for k, v in list(row.items())[:30] if v},
            }
        )
    return out, errors


# ── Shortlisted teams ──────────────────────────────────────────────────
LEADER_WORDS = {"lead", "leader", "teamlead", "teamleader", "captain", "yes", "y", "true", "1"}
MAX_MEMBERS = 5


def _is_wide(rows: list[dict]) -> bool:
    """One row per team (Lead Name, Member 2 Name, …) rather than one row per member."""
    keys = set().union(*(r.keys() for r in rows)) if rows else set()
    return any(k.startswith(("leadname", "teamleadname", "member2", "leademail", "teamleademail")) for k in keys)


def _member_from(row: dict, prefix_options: tuple[str, ...], team_college: str) -> dict | None:
    def get(*suffixes):
        for prefix in prefix_options:
            for suf in suffixes:
                value = row.get(prefix + suf, "")
                if value:
                    return value
        return ""

    name = get("name", "fullname")
    email = get("email", "emailid", "mail")
    phone = get("phone", "phonenumber", "number", "mobile", "mobilenumber", "contact", "whatsapp")
    if not (name or email or phone):
        return None
    return {"name": name, "email": email, "phone": phone, "college": get("college", "collegename") or team_college}


def team_rows(rows: list[dict]) -> list[dict]:
    """→ [{row, team_name, team_code, status, track, members:[{row,name,email,phone,college,is_leader}]}]"""
    if _is_wide(rows) or all(set(row) <= {"teamid", "teamname", "teamcode", "teamstatus", "track"} for row in rows):
        return _team_rows_wide(rows)
    return _team_rows_long(rows)


def _team_rows_wide(rows: list[dict]) -> list[dict]:
    teams = []
    for n, row in enumerate(rows, start=2):
        team_college = pick(row, "college", "collegename", "institution", "university", avoid=("lead", "member"))
        members = []
        lead = _member_from(row, ("lead", "teamlead", "leader", "member1"), team_college)
        if lead:
            members.append({**lead, "row": n, "is_leader": True})
        for i in range(2, MAX_MEMBERS + 2):  # one extra column set → flagged as too many members
            m = _member_from(row, (f"member{i}", f"participant{i}"), team_college)
            if m:
                members.append({**m, "row": n, "is_leader": False})
        teams.append(
            {
                "row": n,
                "team_name": pick(row, "teamname", "team"),
                "team_code": pick(row, "teamcode", "teamid"),
                "status": pick(row, "teamstatus", "status").lower(),
                "track": pick(row, "track", "theme", "domain"),
                "members": members,
            }
        )
    return teams


def _team_rows_long(rows: list[dict]) -> list[dict]:
    teams: dict[str, dict] = {}
    for n, row in enumerate(rows, start=2):
        team_name = pick(row, "teamname", "team")
        teams.setdefault(" ".join(team_name.lower().split()) or f"__row{n}", {
            "row": n,
            "team_name": team_name,
            "team_code": pick(row, "teamcode", "teamid"),
            "status": pick(row, "teamstatus", "status").lower(),
            "track": pick(row, "track", "theme", "domain"),
            "members": [],
        })["members"].append(
            {
                "row": n,
                "name": pick(row, "membername", "participantname", "name", "fullname", avoid=("team", "college")),
                "email": pick(row, "email", "emailid", "mail", avoid=("team",)),
                "phone": pick(row, "phone", "mobile", "contact", "phonenumber", "whatsapp"),
                "college": pick(row, "college", "institution", "collegename", "university"),
                "is_leader": _norm(pick(row, "role", "isleader", "leader", "teamlead")) in LEADER_WORDS,
            }
        )
    return list(teams.values())


# ── Excel template ─────────────────────────────────────────────────────
def build_team_template(*, results=False, pending=None) -> bytes:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.worksheet.datavalidation import DataValidation

    wb = Workbook()
    ws = wb.active
    ws.title = "Teams"
    headers = ["Team ID", "Team Name", "College", "Track", "Team Status", "Lead Name", "Lead Email", "Lead Phone"]
    for i in range(2, MAX_MEMBERS + 1):
        headers += [f"Member {i} Name", f"Member {i} Email", f"Member {i} Phone"]
    if results or pending is not None:
        headers[:5] = ["Team ID", "Team Name", "College Name"]
        ws.append(headers[:3] if results else headers)
        ws.freeze_panes = "C2"
        ws.row_dimensions[1].height = 28
        for cell in ws[1]:
            cell.font = Font(bold=True, color="FFFFFF")
            cell.fill = PatternFill("solid", fgColor="BE1628")
            ws.column_dimensions[cell.column_letter].width = 20 if cell.column == 1 else 34
        for index, team in enumerate(pending or [], 2):
            for col, value in enumerate((team.code, team.name, team.college), 1):
                cell = ws.cell(index, col, value)
                cell.data_type = "s"
        for row in range(2, max(502, ws.max_row + 1)):
            ws.cell(row, 1).number_format = "@"
        buf = io.BytesIO()
        wb.save(buf)
        return buf.getvalue()
    ws.append(headers)
    ws.append(["HS-001", "Code Crusaders", "Karpagam Academy of Higher Education", "AgroTech", "shortlisted",
               "Arun Kumar", "arun.kumar@example.com", "9876543210", "Bala S", "bala.s@example.com", "9876500001",
               "Charu M", "charu.m@example.com", "9876500002"])
    ws.append(["HS-002", "Solo Hacker", "PSG College of Technology", "Open Innovation", "shortlisted",
               "Divya R", "divya.r@example.com", "9876500003"])
    ws.append(["HS-003", "Null Pointers", "Kumaraguru College of Technology", "MedTech", "waitlist",
               "Ezhil V", "ezhil.v@example.com", "9876500004", "Farhan A", "farhan.a@example.com", "9876500005"])
    head_fill = PatternFill("solid", fgColor="E5191F")
    lead_fill = PatternFill("solid", fgColor="FBD5D6")
    for col, cell in enumerate(ws[1], start=1):
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = head_fill
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        ws.column_dimensions[cell.column_letter].width = 30 if col == 3 else 22
        if 6 <= col <= 8:
            for r in range(2, 5):
                ws.cell(row=r, column=col).fill = lead_fill
    ws.row_dimensions[1].height = 32
    ws.freeze_panes = "C2"
    status_rule = DataValidation(type="list", formula1='"shortlisted,waitlist"', allow_blank=True)
    ws.add_data_validation(status_rule)
    status_rule.add("E2:E500")
    # Phone and email columns as text, so Excel doesn't turn numbers into 9.87E+09.
    for col in range(1, len(headers) + 1):
        for r in range(2, 501):
            ws.cell(row=r, column=col).number_format = "@"

    info = wb.create_sheet("How to fill")
    lines = [
        "HackSprint 3.0: shortlisted teams upload template",
        "",
        "• One row per team. Delete the 3 example rows before uploading.",
        "• Team ID (unique, up to 16 characters) and Team Name are required.",
        "For results only, leave members blank. Otherwise include Lead Name, Email and Phone. Members 2–5 are optional: leave unused columns empty.",
        "• Every email must be unique. Each person logs in to the participant portal with their own email.",
        "• Phone: 10-digit mobile number (with or without +91).",
        "• College: applies to everyone in the team.",
        "• Team Status: 'shortlisted' (can log in and pay) or 'waitlist' (listed on results, can't log in yet). Empty = shortlisted.",
        "• Track is optional.",
        "• Upload in the organiser console: Teams & members → Import → Check file → Import.",
        "• Nothing is saved if any row has a problem. The checker lists exactly which rows to fix.",
    ]
    for line in lines:
        info.append([line])
    info["A1"].font = Font(bold=True, size=14, color="E5191F")
    info.column_dimensions["A"].width = 120
    wb.active = 0

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
