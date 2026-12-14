import numpy as np
import pytest
from backend.audio import apply_operations, AudioError
from backend.models import youtube_url, Operation

def test_selection_is_local_and_nondestructive():
    original = np.full((800, 2), .5, dtype=np.float32)
    result = apply_operations(original, 100, [{'type':'volume','start':2,'end':5,'value':-6}])
    np.testing.assert_array_equal(result[:200], original[:200])
    np.testing.assert_array_equal(result[500:], original[500:])
    np.testing.assert_allclose(result[200:500], .5 * 10 ** (-6/20))
    assert original[300, 0] == .5

def test_cut_trim_fade_and_limiter():
    audio = np.full((800, 2), .5, dtype=np.float32)
    assert len(apply_operations(audio,100,[{'type':'trim','start':2,'end':5}])) == 300
    assert len(apply_operations(audio,100,[{'type':'cut','start':2,'end':5}])) == 500
    fade = apply_operations(audio,100,[{'type':'fade','start':2,'end':5,'value':1,'fadeOut':1}])
    assert fade[200,0] == fade[499,0] == 0
    np.testing.assert_array_equal(fade[500:],audio[500:])
    assert apply_operations(audio,100,[{'type':'volume','start':0,'end':8,'value':12}]).max() == 1
    with pytest.raises(AudioError):
        apply_operations(audio,100,[{'type':'cut','start':0,'end':8}])

@pytest.mark.parametrize('url', ['https://evil.test/watch?v=abcdefghijk','https://youtube.com.evil.test/watch?v=abcdefghijk','file:///etc/passwd','https://www.youtube.com@127.0.0.1/watch?v=abcdefghijk','https://youtube.com:9000/watch?v=abcdefghijk','https://youtube.com/playlist?list=123'])
def test_link_validation_rejects_non_video_sources(url):
    with pytest.raises(ValueError): youtube_url(url)

def test_link_normalization_and_operation_validation():
    assert youtube_url('https://youtu.be/abcdefghijk?t=2') == 'https://www.youtube.com/watch?v=abcdefghijk'
    with pytest.raises(ValueError): Operation(type='volume',start=5,end=2,value=0)
    with pytest.raises(ValueError): Operation(type='volume',start=2,end=5,value=20)
