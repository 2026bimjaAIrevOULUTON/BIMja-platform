from fontTools import subset
from fontTools.ttLib import TTFont
from pathlib import Path
import base64,json,io,sys
source=Path(sys.argv[1]) if len(sys.argv)>1 else Path("/tmp/bimja-roboto")
out={}
chars={i:bytes([i]).decode('cp1252',errors='replace') for i in range(32,256)}
for style in ['Regular','Bold']:
 f=TTFont(source/('src/hinted/Roboto-'+style+'.ttf'))
 options=subset.Options();options.recalc_timestamp=False;options.hinting=False
 sub=subset.Subsetter(options=options);sub.populate(unicodes=[ord(c) for c in chars.values() if c!='\ufffd']);sub.subset(f)
 b=io.BytesIO();f.save(b);em=f['head'].unitsPerEm;scale=lambda x:round(x*1000/em)
 cmap=f.getBestCmap();widths=[scale(f['hmtx'][cmap.get(ord(c),'.notdef')][0]) for c in chars.values()]
 out[style.lower()]={'name':'BIMjaRoboto'+style,'data':base64.b64encode(b.getvalue()).decode(),'widths':widths,'bbox':[scale(getattr(f['head'],n)) for n in ['xMin','yMin','xMax','yMax']],'ascent':scale(f['hhea'].ascent),'descent':scale(f['hhea'].descent),'capHeight':scale(f['OS/2'].sCapHeight)}
Path('src/docs/pdf-fonts.js').write_text('// Subsets of Roboto, Apache-2.0; see licenses/Roboto-LICENSE.txt and scripts/fonts/README.md.\nexport const PDF_FONTS = '+json.dumps(out,separators=(',',':'))+';\n')
