import os
from .settings import DATA

def client():
    import boto3
    return boto3.client('s3', endpoint_url=os.getenv('S3_ENDPOINT') or None)

def publish(job_id, name):
    bucket = os.getenv('S3_BUCKET')
    if bucket:
        client().upload_file(str(DATA / job_id / name), bucket, f'{job_id}/{name}', ExtraArgs={'ContentType': 'audio/wav' if name.endswith('.wav') else 'application/octet-stream'})
    # Access always goes through an expiring, unguessable capability endpoint.
    return f'/files/{job_id}/{name}'

def remote_file(job_id, name, seconds):
    bucket = os.getenv('S3_BUCKET')
    if bucket:
        return client().generate_presigned_url('get_object', Params={'Bucket': bucket, 'Key': f'{job_id}/{name}'}, ExpiresIn=max(1, min(60, int(seconds))))

def delete_prefix(job_id):
    bucket = os.getenv('S3_BUCKET')
    if bucket:
        s3 = client()
        for page in s3.get_paginator('list_objects_v2').paginate(Bucket=bucket, Prefix=f'{job_id}/'):
            keys = [{'Key': o['Key']} for o in page.get('Contents', [])]
            if keys:
                s3.delete_objects(Bucket=bucket, Delete={'Objects': keys})
