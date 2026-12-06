from pypdf import PdfReader
import sys
r=PdfReader(sys.argv[1])
for p in r.pages:
    for ref in p['/Resources']['/Font'].values():
        f=ref.get_object()
        assert f['/Subtype']=='/TrueType'
        data=f['/FontDescriptor']['/FontFile2'].get_data()
        assert data[:4]==b'\x00\x01\x00\x00', 'embedded TrueType header'
        assert f['/ToUnicode'].get_data()
s=''.join(p.extract_text() for p in r.pages)
assert 'BIMja café £ 123' in s and 'Bold embedded' in s,repr(s)
print('ok embedded regular/bold TrueType and Unicode extraction')
