#!/usr/bin/env python3
import argparse
import os
from pathlib import Path

from PIL import Image, ImageEnhance, ImageOps
from reportlab.lib.colors import HexColor, white
from reportlab.lib.pagesizes import landscape
from reportlab.lib.units import inch
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.pdfgen import canvas

PAGE = (13.333 * inch, 7.5 * inch)
W, H = PAGE
NAVY = HexColor('#03152F')
NAVY_2 = HexColor('#071D3D')
BLUE = HexColor('#0874E8')
BLUE_SOFT = HexColor('#EAF3FF')
TEXT = HexColor('#0B1930')
MUTED = HexColor('#6F7B8E')
LIGHT = HexColor('#F3F5F8')
LINE = HexColor('#DDE4EC')
GREEN = HexColor('#1CAF75')


def wrap(text, font, size, max_width):
	lines = []
	for paragraph in text.splitlines() or ['']:
		words, current = paragraph.split(), ''
		for word in words:
			candidate = f'{current} {word}'.strip()
			if current and stringWidth(candidate, font, size) > max_width:
				lines.append(current)
				current = word
			else:
				current = candidate
		if current:
			lines.append(current)
	return lines


def text_block(c, text, x, y, max_width, size=15, leading=20, color=TEXT, font='Helvetica'):
	c.setFillColor(color)
	c.setFont(font, size)
	for line in wrap(text, font, size, max_width):
		c.drawString(x, y, line)
		y -= leading
	return y


def brand(c, dark=False):
	color = white if dark else NAVY
	c.setFillColor(color)
	c.setFont('Helvetica-Bold', 16)
	c.drawString(42, H - 45, 'BONDIOLI')
	c.drawString(42, H - 61, '& PAVESI')
	c.setStrokeColor(BLUE)
	c.setLineWidth(3)
	c.line(131, H - 62, 131, H - 39)
	c.setFont('Helvetica-Bold', 8)
	c.setFillColor(BLUE if not dark else HexColor('#67ADFF'))
	c.drawString(143, H - 53, 'DATAVERSE BULK TOOL')


def footer(c, page, dark=False):
	c.setFont('Helvetica', 7)
	c.setFillColor(HexColor('#8FA0B7') if not dark else HexColor('#7790B1'))
	c.drawString(42, 24, 'BONDIOLI & PAVESI  /  DATAVERSE OPERATIONS')
	c.drawRightString(W - 42, 24, f'{page:02d}')


def base(c, page, dark=False):
	c.setFillColor(NAVY if dark else LIGHT)
	c.rect(0, 0, W, H, fill=1, stroke=0)
	if dark:
		c.setStrokeColor(HexColor('#0D3A72'))
		c.setLineWidth(0.7)
		for radius in (145, 205, 265):
			c.circle(W - 90, H - 85, radius, fill=0, stroke=1)
	else:
		c.setFillColor(HexColor('#E7F1FC'))
		c.circle(W - 40, H + 10, 175, fill=1, stroke=0)
	brand(c, dark)
	footer(c, page, dark)


def prep_image(source, temp_dir, name, width, height, cover=True, crop=None):
	img = Image.open(source).convert('RGB')
	if crop:
		img = img.crop(crop)
	target = (max(1, int(width * 2)), max(1, int(height * 2)))
	if cover:
		img = ImageOps.fit(img, target, method=Image.Resampling.LANCZOS, centering=(0.5, 0.5))
	else:
		img.thumbnail(target, Image.Resampling.LANCZOS)
	img = ImageEnhance.Sharpness(img).enhance(1.08)
	path = temp_dir / f'{name}.jpg'
	img.save(path, quality=91, optimize=True)
	return path


def screen(c, image_path, x, y, width, height, radius=10, border=LINE):
	c.setFillColor(HexColor('#DCE4EE'))
	c.roundRect(x + 5, y - 5, width, height, radius, fill=1, stroke=0)
	c.saveState()
	clip = c.beginPath()
	clip.roundRect(x, y, width, height, radius)
	c.clipPath(clip, stroke=0, fill=0)
	c.drawImage(str(image_path), x, y, width, height, preserveAspectRatio=False, mask='auto')
	c.restoreState()
	c.setStrokeColor(border)
	c.setLineWidth(0.8)
	c.roundRect(x, y, width, height, radius, fill=0, stroke=1)


def eyebrow(c, text, x, y, dark=False):
	c.setFillColor(HexColor('#67ADFF') if dark else BLUE)
	c.setFont('Helvetica-Bold', 8)
	c.drawString(x, y, text.upper())


def title(c, text, x, y, size=34, dark=False, width=830):
	color = white if dark else TEXT
	c.setFillColor(color)
	c.setFont('Helvetica-Bold', size)
	for line in wrap(text, 'Helvetica-Bold', size, width):
		c.drawString(x, y, line)
		y -= size * 1.08
	return y


def metric(c, x, y, number, label, dark=False):
	c.setFillColor(HexColor('#0C2D58') if dark else white)
	c.roundRect(x, y, 128, 60, 9, fill=1, stroke=0)
	c.setFillColor(HexColor('#70B5FF') if dark else BLUE)
	c.setFont('Helvetica-Bold', 19)
	c.drawString(x + 14, y + 30, number)
	c.setFillColor(HexColor('#AFC2DA') if dark else MUTED)
	c.setFont('Helvetica-Bold', 7)
	c.drawString(x + 14, y + 14, label.upper())


def pill(c, text, x, y, color=BLUE):
	w = stringWidth(text, 'Helvetica-Bold', 8) + 24
	c.setFillColor(BLUE_SOFT)
	c.roundRect(x, y, w, 23, 12, fill=1, stroke=0)
	c.setFillColor(color)
	c.setFont('Helvetica-Bold', 8)
	c.drawString(x + 12, y + 8, text.upper())
	return w


def slide_cover(c, images, temp):
	base(c, 1, True)
	eyebrow(c, 'Enterprise data operations platform', 54, H - 118, True)
	y = title(c, 'Dataverse\nBulk Tool', 54, H - 166, 50, True, 450)
	c.setFillColor(BLUE)
	c.rect(54, y - 5, 94, 5, fill=1, stroke=0)
	text_block(c, 'Fast, controlled and production-ready operations for Microsoft Dataverse.', 54, y - 45, 430, 17, 24, HexColor('#C3D1E4'))
	metric(c, 54, 83, 'RU / EN / IT', 'Localized workspace', True)
	metric(c, 194, 83, 'XRM v9.2', 'Native Web API', True)
	metric(c, 334, 83, '100K+', 'Virtualized results', True)
	img = prep_image(images['auth'], temp, 'cover_auth', 400, 240, True)
	screen(c, img, 520, 145, 400, 240, 12, HexColor('#1D4A82'))
	c.setFillColor(HexColor('#0B2B55'))
	c.roundRect(555, 105, 330, 42, 21, fill=1, stroke=0)
	c.setFillColor(GREEN)
	c.circle(577, 126, 4, fill=1, stroke=0)
	c.setFillColor(white)
	c.setFont('Helvetica-Bold', 9)
	c.drawString(590, 122, 'Secure Microsoft sign-in - no credentials stored')
	c.showPage()


def slide_workspace(c, images, temp):
	base(c, 2)
	eyebrow(c, '01 / Workspace', 54, H - 104)
	title(c, 'One focused workspace for every data operation', 54, H - 137, 31)
	text_block(c, 'A consistent UI guides users from source selection to verified execution, while keeping high-risk actions explicit and auditable.', 54, H - 184, 780, 13, 18, MUTED)
	img = prep_image(images['import'], temp, 'workspace_import', 852, 274, True)
	screen(c, img, 54, 54, 852, 274)
	pill(c, 'Create', 70, 68)
	pill(c, 'Update', 145, 68)
	pill(c, 'Upsert', 224, 68)
	c.showPage()


def slide_import(c, images, temp):
	base(c, 3)
	eyebrow(c, '02 / Excel pipeline', 54, H - 104)
	title(c, 'Excel to Dataverse in four controlled steps', 54, H - 137, 31)
	steps = [('01', 'SOURCE', 'XLSX, XLS or CSV'), ('02', 'MAPPING', 'Table and typed fields'), ('03', 'VALIDATION', 'Lookups, GUIDs and errors'), ('04', 'EXECUTION', 'Progress and row report')]
	for i, (n, head, body) in enumerate(steps):
		x = 54 + i * 220
		c.setFillColor(white)
		c.roundRect(x, 320, 203, 82, 10, fill=1, stroke=0)
		c.setFillColor(BLUE if i == 0 else HexColor('#8CA0B7'))
		c.setFont('Helvetica-Bold', 18)
		c.drawString(x + 14, 364, n)
		c.setFillColor(TEXT)
		c.setFont('Helvetica-Bold', 9)
		c.drawString(x + 51, 366, head)
		c.setFillColor(MUTED)
		c.setFont('Helvetica', 8)
		c.drawString(x + 51, 347, body)
	img = prep_image(images['import'], temp, 'import_crop', 852, 224, True, crop=(0, 90, 2048, 630))
	screen(c, img, 54, 68, 852, 224)
	c.showPage()


def slide_odata(c, images, temp):
	base(c, 4, True)
	eyebrow(c, '03 / Visual OData builder', 54, H - 104, True)
	title(c, 'Build complex queries without mixing context', 54, H - 137, 31, True)
	text_block(c, 'Primary table fields and related records are separated into clear groups. Relationship types remain visible throughout filtering.', 54, H - 180, 810, 13, 18, HexColor('#B8C9DE'))
	img = prep_image(images['odata'], temp, 'odata_builder', 852, 222, True)
	screen(c, img, 54, 105, 852, 222, 10, HexColor('#234D7D'))
	labels = [('PRIMARY TABLE', 'Direct field filtering'), ('N:1 / 1:N / N:N', 'Relationship-aware conditions'), ('$SELECT / $FILTER', 'Live executable OData path')]
	for i, (head, body) in enumerate(labels):
		x = 54 + i * 286
		c.setFillColor(HexColor('#0B2A50'))
		c.roundRect(x, 52, 268, 45, 8, fill=1, stroke=0)
		c.setFillColor(HexColor('#66ADFF'))
		c.setFont('Helvetica-Bold', 8)
		c.drawString(x + 13, 77, head)
		c.setFillColor(HexColor('#B7C9DE'))
		c.setFont('Helvetica', 8)
		c.drawString(x + 13, 61, body)
	c.showPage()


def slide_bulk(c, images, temp):
	base(c, 5)
	eyebrow(c, '04 / XRM Web API operations', 54, H - 104)
	title(c, 'Bulk operations beyond basic CRUD', 54, H - 137, 31)
	text_block(c, 'Retrieve, transform and execute at scale with multiple query sources and operation-specific controls.', 54, H - 178, 790, 13, 18, MUTED)
	img = prep_image(images['bulk'], temp, 'bulk_screen', 852, 218, True)
	screen(c, img, 54, 128, 852, 218)
	items = ['Visual OData', 'Saved views', 'FetchXML', 'Single record', 'API console', 'Actions & files']
	for i, item in enumerate(items):
		x = 54 + (i % 3) * 286
		y = 80 - (i // 3) * 36
		c.setFillColor(white)
		c.roundRect(x, y, 268, 30, 7, fill=1, stroke=0)
		c.setFillColor(BLUE)
		c.circle(x + 15, y + 15, 3, fill=1, stroke=0)
		c.setFillColor(TEXT)
		c.setFont('Helvetica-Bold', 9)
		c.drawString(x + 27, y + 11, item)
	c.showPage()


def slide_control(c, images, temp):
	base(c, 6)
	eyebrow(c, '05 / Enterprise control', 54, H - 104)
	title(c, 'Designed to protect production data', 54, H - 137, 31)
	img = prep_image(images['auth'], temp, 'control_auth', 390, 228, True)
	screen(c, img, 54, 132, 390, 228)
	cards = [
		('ETAG SAFETY', 'Optimistic concurrency prevents overwriting newer changes.'),
		('RESILIENT BATCHING', 'Throttling retries and row-level fallback keep execution predictable.'),
		('OPERATION PROFILES', 'Reusable configurations are isolated per Dataverse environment.'),
		('MICROSOFT AUTH', 'Passwords and verification codes stay on Microsoft pages.'),
	]
	for i, (head, body) in enumerate(cards):
		x = 480 + (i % 2) * 218
		y = 258 - (i // 2) * 120
		c.setFillColor(white)
		c.roundRect(x, y, 202, 102, 10, fill=1, stroke=0)
		c.setFillColor(BLUE)
		c.rect(x, y, 4, 102, fill=1, stroke=0)
		c.setFillColor(TEXT)
		c.setFont('Helvetica-Bold', 9)
		c.drawString(x + 18, y + 72, head)
		text_block(c, body, x + 18, y + 52, 166, 9, 13, MUTED)
	c.setFillColor(GREEN)
	c.circle(61, 103, 4, fill=1, stroke=0)
	c.setFillColor(MUTED)
	c.setFont('Helvetica-Bold', 8)
	c.drawString(73, 99, 'SECURE SESSION  /  RU - EN - IT  /  ENVIRONMENT SCOPED')
	c.showPage()


def slide_capabilities(c, images, temp):
	base(c, 7, True)
	eyebrow(c, '06 / Platform capability map', 54, H - 104, True)
	title(c, 'A complete operating layer for Dataverse', 54, H - 137, 31, True)
	cols = [
		('INGEST', ['Excel and CSV', 'Automatic mapping', 'Typed conversion', 'Lookup resolution']),
		('QUERY', ['OData builder', 'FetchXML', 'Saved views', 'Relationship expand']),
		('EXECUTE', ['Create / Update / Upsert', 'Associate / Disassociate', 'Workflow / Custom API', 'File and image data']),
		('CONTROL', ['Operation profiles', 'ETag concurrency', 'Throttling retry', 'Excel error reports']),
	]
	for i, (head, items) in enumerate(cols):
		x = 54 + i * 218
		c.setFillColor(HexColor('#0B2A50'))
		c.roundRect(x, 155, 200, 235, 10, fill=1, stroke=0)
		c.setFillColor(BLUE)
		c.rect(x, 364, 200, 26, fill=1, stroke=0)
		c.setFillColor(white)
		c.setFont('Helvetica-Bold', 9)
		c.drawString(x + 14, 373, head)
		for j, item in enumerate(items):
			y = 328 - j * 42
			c.setFillColor(HexColor('#67ADFF'))
			c.circle(x + 16, y + 3, 3, fill=1, stroke=0)
			c.setFillColor(HexColor('#D4E0EF'))
			c.setFont('Helvetica', 9)
			c.drawString(x + 29, y, item)
	text_block(c, 'Native XRM Web API v9.2. No middleware required for core data operations.', 54, 112, 760, 14, 20, HexColor('#AFC2DA'))
	c.showPage()


def slide_close(c, images, temp):
	base(c, 8, True)
	eyebrow(c, 'Bondioli & Pavesi', 54, H - 112, True)
	title(c, 'Data operations.\nBuilt for full power.', 54, H - 158, 44, True, 470)
	text_block(c, 'A modern, secure and scalable workspace for international Dataverse teams.', 54, H - 270, 430, 16, 23, HexColor('#C3D1E4'))
	img1 = prep_image(images['import'], temp, 'close_import', 290, 178, True, crop=(0, 160, 1500, 1020))
	img2 = prep_image(images['odata'], temp, 'close_odata', 290, 178, True)
	screen(c, img1, 575, 285, 290, 178, 9, HexColor('#234D7D'))
	screen(c, img2, 640, 92, 290, 178, 9, HexColor('#234D7D'))
	c.setFillColor(BLUE)
	c.roundRect(54, 86, 366, 46, 23, fill=1, stroke=0)
	c.setFillColor(white)
	c.setFont('Helvetica-Bold', 11)
	c.drawString(78, 103, 'CREATED AND MAINTAINED BY IHOR NESTERENKO')
	c.showPage()


def build(args):
	output = Path(args.output)
	output.parent.mkdir(parents=True, exist_ok=True)
	temp = Path(args.temp)
	temp.mkdir(parents=True, exist_ok=True)
	images = {'auth': args.auth, 'import': args.import_screen, 'bulk': args.bulk, 'odata': args.odata}
	for path in images.values():
		if not Path(path).exists():
			raise FileNotFoundError(path)
	c = canvas.Canvas(str(output), pagesize=PAGE, pageCompression=1)
	c.setTitle('Dataverse Bulk Tool - Product Presentation')
	c.setAuthor('Ihor Nesterenko')
	slide_cover(c, images, temp)
	slide_workspace(c, images, temp)
	slide_import(c, images, temp)
	slide_odata(c, images, temp)
	slide_bulk(c, images, temp)
	slide_control(c, images, temp)
	slide_capabilities(c, images, temp)
	slide_close(c, images, temp)
	c.save()


if __name__ == '__main__':
	parser = argparse.ArgumentParser()
	parser.add_argument('--auth', required=True)
	parser.add_argument('--import-screen', required=True)
	parser.add_argument('--bulk', required=True)
	parser.add_argument('--odata', required=True)
	parser.add_argument('--output', default='output/pdf/dataverse-bulk-tool-presentation.pdf')
	parser.add_argument('--temp', default='tmp/pdfs')
	build(parser.parse_args())
