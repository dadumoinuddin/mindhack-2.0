import io
import json
import os
from server import app, get_db

client = app.test_client()

# 1. Test Static Routes
assert client.get('/').status_code == 200, 'Home page failed'
assert client.get('/register').status_code == 200, 'Register page failed'
assert client.get('/confirmation').status_code == 200, 'Confirmation page failed'
print('✔ Static routes (/, /register, /confirmation) respond with HTTP 200')

# 2. Test /api/config
res = client.get('/api/config')
assert res.status_code == 200
cfg = res.get_json()
assert cfg['status'] == 'success'
print('✔ /api/config returns valid JSON config:', cfg['fee_display'])

# 3. Test Form Validation Failures
res = client.post('/api/register', data={})
assert res.status_code == 400
data = res.get_json()
assert data['status'] == 'error'
print('✔ Empty registration correctly rejected with 400 & errors')

# 4. Test Valid Registration Submission
dummy_ppt = (io.BytesIO(b'dummy ppt presentation binary payload'), 'presentation.pptx')
res = client.post('/api/register', data={
    'primary_email': 'lead@example.com',
    'team_name': 'ByteForge Innovators',
    'team_size': '3',
    'leader_name': 'Aman Sheik',
    'leader_phone': '+91 98765 43210',
    'college': 'Apex Institute of Technology',
    'teammates': json.dumps([
        {'name': 'Rohan Sharma', 'email': 'rohan@example.com'},
        {'name': 'Priya Patel', 'email': 'priya@example.com'}
    ]),
    'track': 'AI / Machine Learning',
    'project_summary': 'An autonomous cognitive AI agent platform designed for edge devices and distributed nodes.',
    'github_url': 'https://github.com/example/mindhack',
    'agreement': 'true',
    'ppt_file': dummy_ppt
}, content_type='multipart/form-data')

assert res.status_code == 201, f'Registration failed: {res.get_json()}'
reg_data = res.get_json()
reg_id = reg_data['registration_id']
assert reg_id.startswith('MH26-'), 'Invalid ID format'
print(f'✔ Registration successfully created with ID: {reg_id}')

# 5. Test Query Registration Endpoint
res = client.get(f'/api/registration/{reg_id}')
assert res.status_code == 200
info = res.get_json()['data']
assert info['team_name'] == 'ByteForge Innovators'
assert info['track'] == 'AI / Machine Learning'
print(f"✔ Query endpoint returns verified details for team '{info['team_name']}'")

# 6. Test File Storage Security
from server import STORAGE_DIR
files = list(STORAGE_DIR.glob(f"{reg_id}*"))
assert len(files) == 1, 'PPT presentation was not saved in secure storage directory'
print(f"✔ Presentation securely saved in private storage: {files[0].name}")

# 7. Test Razorpay Order creation before credentials
order_res = client.post('/api/payment/create-order', json={'registration_id': reg_id})
# Should return 400 since Razorpay keys are not yet configured in .env
assert order_res.status_code == 400
assert order_res.get_json()['code'] == 'PAYMENT_GATEWAY_NOT_READY'
print("✔ Razorpay order creation gracefully reports pending configuration without inventing fake transactions.")

print("\n🎉 ALL TESTS PASSED SUCCESSFULLY!")

