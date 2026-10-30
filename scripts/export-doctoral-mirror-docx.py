import json, re, sys, subprocess
from pathlib import Path
from docx import Document
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT, WD_TABLE_ALIGNMENT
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

def plain_paragraph(text='', style=None, alignment=None):
    p = doc.add_paragraph(str(text), style=style)
    p.paragraph_format.first_line_indent = Cm(0)
    if alignment is not None: p.alignment = alignment
    return p

def source_note(markers, note=''):
    marks = ', '.join(markers or [])
    base = note or 'Élaboration AIOS à partir des sources documentaires indiquées.'
    return f"Note. {base} Traçabilité interne : {marks}. Validation humaine requise."

p = doc.add_paragraph(style='Title'); p.alignment = WD_ALIGN_PARAGRAPH.CENTER; p.paragraph_format.space_before=Pt(110); p.add_run(title)
plain_paragraph('Elyès Ben Khalifa', alignment=WD_ALIGN_PARAGRAPH.CENTER)
plain_paragraph('Version de travail du manuscrit doctoral', alignment=WD_ALIGN_PARAGRAPH.CENTER)
doc.add_page_break()
for raw in str(draft).splitlines():
    line=raw.strip()
    if not line: continue
    m=re.match(r'^(#{1,3})\s+(.*)',line)
    if m:
        heading=doc.add_heading(m.group(2), level=len(m.group(1)))
        if len(m.group(1))==1: heading.paragraph_format.page_break_before=True
        continue
    if line.startswith(('- ','* ')): plain_paragraph(line[2:], style='List Bullet'); continue
    if re.match(r'^\d+[.)]\s+',line): plain_paragraph(re.sub(r'^\d+[.)]\s+','',line), style='List Number'); continue
    doc.add_paragraph(line)

tables = writing.get('tables') or []
diagrams = writing.get('diagrams') or []
if tables or diagrams:
    doc.add_page_break(); doc.add_heading('Appareil scientifique proposé', level=1)
    plain_paragraph('Les tableaux et schémas ci-dessous sont des propositions éditoriales fondées sur les passages cités. Ils doivent être relus et validés avant intégration au manuscrit.', style='Intense Quote')
for index, item in enumerate(tables, 1):
    plain_paragraph(f"Tableau {index}. {item.get('title') or 'Synthèse documentaire'}", style='Caption', alignment=WD_ALIGN_PARAGRAPH.CENTER)
    columns = item.get('columns') or []
    rows = item.get('rows') or []
    if len(columns) < 2 or not rows: continue
    table = doc.add_table(rows=1, cols=len(columns)); table.style='Table Grid'; table.alignment=WD_TABLE_ALIGNMENT.CENTER
    for pos, label in enumerate(columns):
        cell=table.rows[0].cells[pos]; cell.text=str(label); cell.vertical_alignment=WD_CELL_VERTICAL_ALIGNMENT.CENTER
        for text_run in cell.paragraphs[0].runs: text_run.bold=True
    for row in rows:
        cells=table.add_row().cells
        for pos, value in enumerate((row.get('cells') or [])[:len(columns)]): cells[pos].text=str(value)
    plain_paragraph(source_note(item.get('evidence_markers'), item.get('note')), style='Caption')

for index, item in enumerate(diagrams, 1):
    plain_paragraph(f"Figure {index}. {item.get('title') or 'Schéma conceptuel'}", style='Caption', alignment=WD_ALIGN_PARAGRAPH.CENTER)
    nodes={str(x.get('id')):str(x.get('label')) for x in item.get('nodes') or []}
    table=doc.add_table(rows=0, cols=3); table.style='Light Shading Accent 1'; table.alignment=WD_TABLE_ALIGNMENT.CENTER
    for edge in item.get('edges') or []:
        cells=table.add_row().cells
        cells[0].text=nodes.get(str(edge.get('from')),str(edge.get('from') or ''))
        relation=str(edge.get('label') or 'relation')
        if edge.get('status')=='INFERENCE': relation += ' [relation interprétative]'
        cells[1].text='→ '+relation+' →'
        cells[2].text=nodes.get(str(edge.get('to')),str(edge.get('to') or ''))
        for cell in cells: cell.vertical_alignment=WD_CELL_VERTICAL_ALIGNMENT.CENTER
    plain_paragraph(source_note(item.get('evidence_markers'), item.get('note')), style='Caption')

for index, figure in enumerate(writing.get('figures') or [], 1):
    image = Path(str(figure.get('image_path') or ''))
    if not image.is_file() or not figure.get('source_note'): continue
    p=doc.add_paragraph(); p.alignment=WD_ALIGN_PARAGRAPH.CENTER; p.paragraph_format.first_line_indent=Cm(0)
    p.add_run().add_picture(str(image), width=Cm(15.5))
    plain_paragraph(f"Figure {index + len(diagrams)}. {figure.get('caption') or image.stem}", style='Caption', alignment=WD_ALIGN_PARAGRAPH.CENTER)
    plain_paragraph(f"Source : {figure.get('source_note')}", style='Caption', alignment=WD_ALIGN_PARAGRAPH.CENTER)

suggestions = writing.get('illustration_suggestions') or []
if suggestions:
    doc.add_heading('Illustrations à rechercher et valider', level=2)
    for item in suggestions:
        p=plain_paragraph(style='List Bullet')
        p.add_run(str(item.get('title') or 'Illustration')).bold=True
        p.add_run(' — '+str(item.get('purpose') or '')+' Auteur, provenance, licence et droit de réutilisation obligatoires avant insertion.')

bilingual_quotes = writing.get('bilingual_quotes') or []
if bilingual_quotes:
    doc.add_heading('Citations bilingues proposées', level=2)
    plain_paragraph('L’extrait original demeure la citation scientifique. Sa traduction française est placée en note de bas de page et doit être validée avant intégration définitive.', style='Intense Quote')
    for item in bilingual_quotes:
        original=str(item.get('quote_original') or '').strip()
        citation=str(item.get('citation') or '').strip()
        marker=str(item.get('footnote_marker') or '')
        if not original or not marker: continue
        block=len(re.findall(r"[A-Za-zÀ-ÿ0-9]+", original)) >= 40
        rendered=original if block else '“'+original+'”'
        p=plain_paragraph(rendered+' '+citation+' '+marker, style='Intense Quote' if block else None)
        p.paragraph_format.left_indent=Cm(1.2) if block else Cm(0)

doc.add_page_break(); doc.add_heading('Bibliographie', level=1)
plain_paragraph(writing.get('bibliography_warning') or 'Références générées à partir des métadonnées disponibles ; contrôle humain requis avant dépôt.', style='Intense Quote')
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

for item in writing.get('bilingual_quotes') or []:
    marker=str(item.get('footnote_marker') or '')
    translation=str(item.get('translation_fr') or '').strip()
    if not marker or not translation or not helper.exists(): continue
    label='Notre traduction.' if item.get('translation_status')=='HUMAN_VALIDATED' else 'Traduction de travail produite par AIOS ; à valider avant dépôt.'
    note=f'Traduction française : « {translation} » {label}'
    tmp=output.with_suffix('.translation-footnote.tmp.docx'); subprocess.run([sys.executable,str(helper),str(output),'--kind','footnote','--marker',marker,'--text',note,'--out',str(tmp)],check=True,stdout=subprocess.DEVNULL); tmp.replace(output)
