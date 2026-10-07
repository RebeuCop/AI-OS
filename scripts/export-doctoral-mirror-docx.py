import json, re, sys, subprocess
from pathlib import Path
from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
from docx.shared import Cm, Pt, RGBColor

source, output = map(Path, sys.argv[1:3])
run = json.loads(source.read_text(encoding='utf-8-sig'))
writing = run.get('writing') or {}
title = writing.get('title') or 'Document expérimental du miroir IA'
draft = writing.get('draft_markdown') or writing.get('draft') or writing.get('summary') or ''
doc = Document()
sec = doc.sections[0]
sec.top_margin, sec.bottom_margin, sec.left_margin, sec.right_margin = Cm(2.5), Cm(2.5), Cm(3), Cm(2.5)
styles = doc.styles
styles['Normal'].font.name = 'Times New Roman'; styles['Normal'].font.size = Pt(12)
styles['Normal'].paragraph_format.space_after = Pt(0); styles['Normal'].paragraph_format.line_spacing_rule = WD_LINE_SPACING.ONE_POINT_FIVE; styles['Normal'].paragraph_format.first_line_indent = Cm(1.25); styles['Normal'].paragraph_format.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
styles['Title'].font.name = 'Times New Roman'; styles['Title'].font.size = Pt(20); styles['Title'].font.color.rgb = RGBColor(0, 0, 0)
for name, size in [('Heading 1', 17), ('Heading 2', 14), ('Heading 3', 12)]:
    styles[name].font.name = 'Times New Roman'; styles[name].font.size = Pt(size); styles[name].font.color.rgb = RGBColor(0, 0, 0); styles[name].paragraph_format.keep_with_next = True
p = doc.add_paragraph(style='Title'); p.alignment = WD_ALIGN_PARAGRAPH.CENTER; p.paragraph_format.space_before=Pt(110); p.add_run(title)
p=doc.add_paragraph('Elyès Ben Khalifa'); p.alignment=WD_ALIGN_PARAGRAPH.CENTER; p.paragraph_format.first_line_indent=Cm(0)
p=doc.add_paragraph('Version de travail du manuscrit doctoral'); p.alignment=WD_ALIGN_PARAGRAPH.CENTER; p.paragraph_format.first_line_indent=Cm(0)
doc.add_page_break()
for raw in str(draft).splitlines():
    line=raw.strip()
    if not line: continue
    m=re.match(r'^(#{1,3})\s+(.*)',line)
    if m:
        heading=doc.add_heading(m.group(2), level=len(m.group(1)))
        if len(m.group(1))==1: heading.paragraph_format.page_break_before=True
        continue
    if line.startswith(('- ','* ')): doc.add_paragraph(line[2:], style='List Bullet'); continue
    if re.match(r'^\d+[.)]\s+',line): doc.add_paragraph(re.sub(r'^\d+[.)]\s+','',line), style='List Number'); continue
    doc.add_paragraph(line)
for index, figure in enumerate(writing.get('figures') or [], 1):
    image = Path(str(figure.get('image_path') or ''))
    if not image.is_file() or not figure.get('source_note'):
        continue
    p=doc.add_paragraph(); p.alignment=WD_ALIGN_PARAGRAPH.CENTER; p.paragraph_format.first_line_indent=Cm(0)
    p.add_run().add_picture(str(image), width=Cm(15.5))
    caption=doc.add_paragraph(f"Figure {index}. {figure.get('caption') or image.stem}", style='Caption')
    caption.alignment=WD_ALIGN_PARAGRAPH.CENTER
    source_note=doc.add_paragraph(f"Source : {figure.get('source_note')}", style='Caption')
    source_note.alignment=WD_ALIGN_PARAGRAPH.CENTER

doc.add_page_break(); doc.add_heading('Bibliographie', level=1)
for entry in writing.get('bibliography') or []:
    p = doc.add_paragraph(str(entry)); p.paragraph_format.first_line_indent = Cm(-0.7); p.paragraph_format.left_indent = Cm(0.7)
footer=sec.footer.paragraphs[0]; footer.alignment=WD_ALIGN_PARAGRAPH.CENTER; footer.add_run('Elyès Ben Khalifa · Manuscrit doctoral')
doc.save(output)

helper = Path(__file__).with_name('insert-docx-note.py')
for src in run.get('sources') or []:
    meta=src.get('bibliographic_metadata') or {}
    if meta.get('authors') or meta.get('organisation') or meta.get('organization'): continue
    marker='[[FN-'+str(src.get('marker') or '')+']]'
    if marker not in draft or not helper.exists(): continue
    loc=src.get('locator') or {}; where=('p. '+str(loc.get('page'))) if loc.get('page') else 'emplacement non paginé'
    url=meta.get('url') or (('https://doi.org/'+str(meta.get('doi')).replace('https://doi.org/','')) if meta.get('doi') else '') or src.get('source_path','')
    note=', '.join(str(x) for x in [meta.get('title') or Path(src.get('source_path','Source documentaire')).name,meta.get('year') or 's. d.',where,url,'auteur à identifier manuellement'] if x)
    tmp=output.with_suffix('.footnote.tmp.docx'); subprocess.run([sys.executable,str(helper),str(output),'--kind','footnote','--marker',marker,'--text',note,'--out',str(tmp)],check=True,stdout=subprocess.DEVNULL); tmp.replace(output)

