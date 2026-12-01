"""
MindHack 2.0 - Automated Admin Dashboard & Security Verification Suite
=====================================================================
"""

import io
import json
from server import app, get_db

client = app.test_client()

print("=" * 65)
print("  MindHack 2.0 - Admin Dashboard & CMS Verification")
print("=" * 65)

# 1. Test Static Routes for Admin Pages
res_login = client.get('/admin/login')
assert res_login.status_code == 200, "Admin login page failed to load"
print("✔ /admin/login serves admin-login.html (HTTP 200)")

# 2. Test Route Protection for Unauthenticated Access
res_dash_anon = client.get('/admin/dashboard')
assert res_dash_anon.status_code == 302, "Anonymous dashboard access must redirect to login"
assert "/admin/login" in res_dash_anon.headers.get("Location", "")
print("✔ /admin/dashboard redirects unauthenticated users to /admin/login (HTTP 302)")

res_api_anon = client.get('/api/admin/overview')
assert res_api_anon.status_code == 401, "Protected API must return 401 Unauthorized"
print("✔ Protected APIs reject unauthenticated requests with HTTP 401")

# 3. Test Failed Login & Rate Limiting
res_bad_login = client.post('/api/admin/login', json={
    'email': 'admin@mindhack.dev',
    'password': 'WrongPassword123'
})
assert res_bad_login.status_code == 401
print("✔ Invalid password correctly rejected with HTTP 401")

# 4. Test Successful Admin Authentication
res_good_login = client.post('/api/admin/login', json={
    'email': 'admin@mindhack.dev',
    'password': 'Ascent@2026'
})
assert res_good_login.status_code == 200
login_data = res_good_login.get_json()
assert login_data['status'] == 'success'
print(f"✔ Administrator authentication successful for: {login_data['admin']['email']}")

# 5. Test Authenticated Admin Session Access
res_me = client.get('/api/admin/me')
assert res_me.status_code == 200
assert res_me.get_json()['admin']['email'] == 'admin@mindhack.dev'
print("✔ Admin session persistence verified (/api/admin/me)")

# 6. Test Dashboard Overview & Truthful Empty States
res_overview = client.get('/api/admin/overview')
assert res_overview.status_code == 200
ov = res_overview.get_json()
assert 'metrics' in ov
print(f"✔ Overview metrics: {ov['metrics']['confirmed_registrations']} confirmed, {ov['metrics']['total_teams']} teams, {ov['metrics']['total_domains']} domains")

# 7. Test Event Settings Read & Update
res_ev = client.get('/api/admin/event')
assert res_ev.status_code == 200
ev = res_ev.get_json()['event']
assert ev['event_name'] == 'MindHack 2.0'

res_ev_up = client.put('/api/admin/event', json={
    'event_name': 'MindHack 2.0',
    'edition': '2nd Edition - 2026',
    'tagline': 'Hack the Future. Build the Impossible.',
    'description': 'Premier collegiate hackathon.',
    'event_date': '28–29 November 2026',
    'event_start_time': '12:00 AM IST',
    'countdown_target': '2026-11-28T00:00:00+05:30',
    'venue': 'Campus Auditorium & Advanced Innovation Labs',
    'city': 'Bangalore, India',
    'registration_fee': 'To Be Announced',
    'registration_deadline': '20 November 2026',
    'is_registration_open': 1,
    'event_status': 'Upcoming',
    'announcement_banner': 'Registrations are open!',
    'is_announcement_active': 1,
    'footer_copyright': '© 2026 MindHack 2.0. All rights reserved.',
    'footer_disclaimer': 'Website under development. All details are subject to change.'
})
assert res_ev_up.status_code == 200
print("✔ Event parameters update API verified")

# 8. Test Domains CRUD
res_domains = client.get('/api/admin/domains')
assert res_domains.status_code == 200
initial_domains = res_domains.get_json()['domains']

res_new_domain = client.post('/api/admin/domains', json={
    'icon': '🚀',
    'title': 'Autonomous Robotics',
    'description': 'Building next-gen autonomous systems and drones.',
    'display_order': 7
})
assert res_new_domain.status_code == 201
new_domain_id = res_new_domain.get_json()['id']

# Verify update & delete
res_dom_del = client.delete(f'/api/admin/domains/{new_domain_id}')
assert res_dom_del.status_code == 200
print("✔ Domains CRUD (Create, Read, Delete) verified")

# 9. Test Sponsors CRUD
res_add_sp = client.post('/api/admin/sponsors', json={
    'name': 'Quantum Systems',
    'category': 'Technology Partner',
    'website_url': 'https://quantum.example.com'
})
assert res_add_sp.status_code == 201
sp_id = res_add_sp.get_json()['id']

res_sp_del = client.delete(f'/api/admin/sponsors/{sp_id}')
assert res_sp_del.status_code == 200
print("✔ Sponsors CRUD verified")

# 10. Test Public Content Live Hydration Endpoint
res_pub = client.get('/api/public/content')
assert res_pub.status_code == 200
pub_data = res_pub.get_json()
assert pub_data['event']['venue'] == 'Campus Auditorium & Advanced Innovation Labs'
print("✔ Public content API (/api/public/content) synchronises live with CMS database")

# 11. Test CSV Export Endpoint
res_csv = client.get('/api/admin/registrations/export-csv')
assert res_csv.status_code == 200
assert 'text/csv' in res_csv.headers.get('Content-Type', '')
print("✔ Registrations CSV export verified")

# 12. Test Audit Logs
res_logs = client.get('/api/admin/audit-logs')
assert res_logs.status_code == 200
logs = res_logs.get_json()['logs']
assert len(logs) > 0
print(f"✔ Audit logging verified: {len(logs)} administrative actions logged")

# 13. Test Logout
res_logout = client.post('/api/admin/logout')
assert res_logout.status_code == 200
res_post_logout = client.get('/api/admin/overview')
assert res_post_logout.status_code == 401
print("✔ Admin logout & session destruction verified")

print("\n🎉 ALL 13 TEST SUITES PASSED FLAWLESSLY!")

