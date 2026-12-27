/**
 * v6/F0 — fayldagi daraja, indeks, formula va rasm jimgina yo'qolmaydi.
 * XML namunalari haqiqiy Microsoft Word 16 saqlagan fayldan olingan (rsid va shrift nomlari qisqartirilgan).
 */
import './helpers/private-db.ts';
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { buildDocx, p, pRuns, run, table } from './helpers/docx.ts';
import { extractDocxText } from '../shared/parser/docx-extract.ts';
import { parseHemisQuizWithReport, preprocessHtmlDocx, PARSER_VERSION } from '../shared/parser/hemis-parser.ts';
import { extractTextByKind, pdfHasImages } from '../src/lib/file-extract.ts';
import { mediaNotes } from '../shared/draft.ts';

// ---------------- Word yozadigan bo'laklar ----------------
const NS = [
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"',
  'xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"',
  'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"',
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"',
  'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"',
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"',
  'xmlns:v="urn:schemas-microsoft-com:vml"', 'xmlns:o="urn:schemas-microsoft-com:office:office"',
].join(' ');
async function docx(body: string): Promise<Buffer> {
  const zip = await JSZip.loadAsync(await buildDocx(''));
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${body}</w:body></w:document>`);
  const image = (id: string, file: string) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${file}"/>`;
  zip.file('word/_rels/document.xml.rels', `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${image('rId4', 'image1.png')}${image('rId5', 'image1.png')}${image('rId6', 'image1.png')}</Relationships>`);
  zip.file('word/media/image1.png', Buffer.from('iVBORw0KGgo=', 'base64'));
  return zip.generateAsync({ type: 'nodebuffer' });
}
const align = (kind: 'superscript' | 'subscript') => (t: string) => `<w:r w:rsidRPr="00B1"><w:rPr><w:vertAlign w:val="${kind}"/></w:rPr><w:t xml:space="preserve">${t}</w:t></w:r>`;
const sup = align('superscript');
const sub = align('subscript');
const PICTURE = '<w:r><w:rPr><w:noProof/></w:rPr><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="76200" cy="76200"/><wp:docPr id="1" name="Рисунок 1"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:blipFill><a:blip r:embed="rId4"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
const SHAPE = '<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor><wps:wsp><wps:spPr/><wps:bodyPr/></wps:wsp></wp:anchor></w:drawing></mc:Choice><mc:Fallback><w:pict><v:rect id="Rect 3" style="position:absolute"/></w:pict></mc:Fallback></mc:AlternateContent></w:r>';
const OLD_PICTURE = '<w:r><w:pict><v:shape id="_x0000_i1025" style="width:75pt;height:75pt"><v:imagedata r:id="rId5" o:title=""/></v:shape></w:pict></w:r>';
const RULE = '<w:r><w:pict><v:rect id="_x0000_i1026" style="width:0;height:1.5pt" o:hralign="center" o:hrstd="t" o:hr="t" fillcolor="#a0a0a0" stroked="f"/></w:pict></w:r>';
const MATHTYPE = '<w:r><w:object w:dxaOrig="620" w:dyaOrig="620"><v:shape id="_x0000_i1027" style="width:31pt;height:31pt" o:ole=""><v:imagedata r:id="rId6" o:title=""/></v:shape><o:OLEObject Type="Embed" ProgID="Equation.DSMT4" ShapeID="_x0000_i1027" DrawAspect="Content" ObjectID="_1" r:id="rId7"/></w:object></w:r>';
const textBox = (inner: string) => `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor><wps:wsp><wps:cNvSpPr txBox="1"/><wps:txbx><w:txbxContent>${inner}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></wp:anchor></w:drawing></mc:Choice><mc:Fallback><w:pict><v:shape id="s" type="#_x0000_t202"><v:textbox><w:txbxContent>${inner}</w:txbxContent></v:textbox></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r>`;

// OMML
const CTRL = '<m:ctrlPr><w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/><w:i/></w:rPr></m:ctrlPr>';
const mr = (t: string) => `<m:r><w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/></w:rPr><m:t>${t}</m:t></m:r>`;
const math = (inner: string) => `<m:oMath>${inner}</m:oMath>`;
const frac = (n: string, d: string) => `<m:f><m:fPr>${CTRL}</m:fPr><m:num>${n}</m:num><m:den>${d}</m:den></m:f>`;
const pow = (b: string, e: string) => `<m:sSup><m:sSupPr>${CTRL}</m:sSupPr><m:e>${b}</m:e><m:sup>${e}</m:sup></m:sSup>`;
const idx = (b: string, i: string) => `<m:sSub><m:sSubPr>${CTRL}</m:sSubPr><m:e>${b}</m:e><m:sub>${i}</m:sub></m:sSub>`;
const root = (e: string, deg = '') => `<m:rad><m:radPr>${deg ? '' : '<m:degHide m:val="1"/>'}${CTRL}</m:radPr>${deg ? `<m:deg>${deg}</m:deg>` : '<m:deg/>'}<m:e>${e}</m:e></m:rad>`;
const nary = (chr: string, lo: string, hi: string, e: string) => `<m:nary><m:naryPr>${chr ? `<m:chr m:val="${chr}"/>` : ''}${CTRL}</m:naryPr><m:sub>${lo}</m:sub><m:sup>${hi}</m:sup><m:e>${e}</m:e></m:nary>`;
const brackets = (e: string, l?: string, r?: string) => `<m:d><m:dPr>${l === undefined ? '' : `<m:begChr m:val="${l}"/><m:endChr m:val="${r}"/>`}${CTRL}</m:dPr><m:e>${e}</m:e></m:d>`;
const func = (name: string, e: string) => `<m:func><m:funcPr>${CTRL}</m:funcPr><m:fName>${name}</m:fName><m:e>${e}</m:e></m:func>`;
const matrix = `<m:m><m:mPr><m:mcs><m:mc><m:mcPr><m:count m:val="2"/></m:mcPr></m:mc></m:mcs>${CTRL}</m:mPr><m:mr><m:e>${mr('1')}</m:e><m:e>${mr('2')}</m:e></m:mr><m:mr><m:e>${mr('3')}</m:e><m:e>${mr('4')}</m:e></m:mr></m:m>`;

const line = async (...runs: string[]) => (await extractDocxText(await docx(pRuns(runs)))).text;
const parse = async (body: string) => parseHemisQuizWithReport((await extractDocxText(await docx(body))).text);
const OPTIONS = p('A) bir') + p('B) ikki') + p('Javob: B');

describe('F0.1 daraja va indeks', () => {
  test("Unicode belgisi bor: 10⁵, H₂O, 10⁻³, x² + y²", async () => {
    assert.equal(await line(run('10'), sup('5'), run(' nechaga teng?')), '10⁵ nechaga teng?');
    assert.equal(await line(run('H'), sub('2'), run('SO'), sub('4')), 'H₂SO₄');
    assert.equal(await line(run('10'), sup('-'), sup('3'), run(' m')), '10⁻³ m', "Word bir darajani bir necha bo'lakka ajratadi");
    assert.equal(await line(run('x'), sup('2 '), run('+ y'), sup('n')), 'x² + yⁿ', "bo'shliq joyida qoladi");
    assert.equal(await line(run('SO'), sub('4'), sup('2-')), 'SO₄²⁻');
    assert.equal(await line(sup('14'), run('C izotopi')), '¹⁴C izotopi', 'chapdagi indeks');
  });

  test("Unicode belgisi yo'q: ^(…) va _(…)", async () => {
    assert.equal(await line(run('e'), sup('x/2')), 'e^(x/2)');
    assert.equal(await line(run('v'), sub("o'rt")), "v_(o'rt)");
    assert.equal(await line(run('a'), sub('A&lt;B')), 'a_(A<B)');
  });

  test("parser belgilari o'zgarmaydi: #, *, ====, ++++, A), (+) daraja qilib qo'yilgan bo'lsa ham", async () => {
    const all = (t: string) => pRuns([sup(t)]);
    const r = await parse([
      pRuns([run('10'), sup('2'), run(' nechaga teng?')]), all('===='), pRuns([sup('#'), run('100')]), all('===='), p('1'), all('++++'),
      p('Ikkinchi savol?'), p('===='), pRuns([sup('*'), run('ha')]), p('===='), all("yo'q"),
    ].join(''));
    assert.deepEqual(r.questions.map((q) => [q.question, q.options, q.correctAnswer, q.needsReview]), [
      ['10² nechaga teng?', ['100', '1'], 0, false],
      ['Ikkinchi savol?', ['ha', "yo'q"], 0, false],
    ]);
    const lettered = await parse(p('1. Savol?') + pRuns([sup('A) '), run('bir')]) + pRuns([run('B) ikki '), sup('(+)')]));
    assert.deepEqual([lettered.questions[0].options, lettered.questions[0].correctAnswer], [['bir', 'ikki'], 1]);
  });

  test("butun qator daraja qilib qo'yilgan bo'lsa, bu daraja emas", async () => {
    assert.equal(await line(sup('1. Savol matni 25?')), '1. Savol matni 25?');
  });

  test("qalin variant daraja bilan ham to'g'ri javob bo'lib qoladi", async () => {
    const r = await parse(p('1. Eng katta son?') + pRuns([run('A) 10', { bold: true }), sup('5')]) + p('B) 10'));
    assert.deepEqual([r.questions[0].options, r.questions[0].correctAnswer], [['10⁵', '10'], 0]);
  });

  test('mammoth zaxirasi: <sup> va <sub>', () => {
    assert.equal(preprocessHtmlDocx('<p>1. 10<sup>5</sup> va H<sub>2</sub>O</p><p>A) e<sup>x/2</sup></p>'), '1. 10⁵ va H₂O\nA) e^(x/2)');
    assert.equal(preprocessHtmlDocx('<p><sup>#</sup>a<sup>2</sup></p>'), '#a²');
    assert.equal(preprocessHtmlDocx('<p>Rasm <img src="" /> shu</p><p><img src="" />1. Savol</p>'), 'Rasm [rasm] shu\n1. Savol [rasm]');
  });

  test('Symbol shriftidagi harf va uzilmas chiziqcha ham yo\'qolmaydi', async () => {
    assert.equal(await line(run('burchak '), '<w:r><w:sym w:font="Symbol" w:char="F061"/></w:r>', run(' = 30')), 'burchak α = 30');
    assert.equal(await line('<w:r><w:rPr><w:rFonts w:ascii="Symbol" w:hAnsi="Symbol"/></w:rPr><w:t>\uF070</w:t></w:r>', run('R')), 'πR');
    assert.equal(await line('<w:r><w:t>5</w:t><w:noBreakHyphen/><w:t>3</w:t></w:r>'), '5-3');
  });
});

describe('F0.2 formula', () => {
  const m = async (inner: string) => line(run('Hisoblang: '), math(inner));

  test('kasr, daraja, indeks, ildiz', async () => {
    assert.equal(await m(frac(mr('1'), mr('2')) + mr('+x')), 'Hisoblang: (1)/(2)+x');
    assert.equal(await m(pow(mr('x'), mr('2')) + mr('+') + idx(mr('a'), mr('1'))), 'Hisoblang: x²+a₁');
    assert.equal(await m(pow(mr('e'), mr('-') + frac(mr('x'), mr('2')))), 'Hisoblang: e^(-(x)/(2))');
    assert.equal(await m(root(mr('x+1')) + mr('-') + root(mr('8'), mr('3'))), 'Hisoblang: √(x+1)-∛(8)');
    assert.equal(await m(mr('2') + root(mr('x'), mr('5'))), 'Hisoblang: 2(⁵√(x))', "ildiz darajasi oldingi sonning darajasiga o'xshab qolmaydi");
  });

  test("yig'indi, integral, limit, funksiya, qavs", async () => {
    assert.equal(await m(nary('∑', mr('i=1'), mr('n'), pow(mr('i'), mr('2')))), 'Hisoblang: ∑ᵢ₌₁ⁿ i²');
    assert.equal(await m(nary('', mr('0'), mr('1'), mr('xdx'))), 'Hisoblang: ∫₀¹ xdx');
    assert.equal(await m(func(`<m:limLow><m:e>${mr('lim')}</m:e><m:lim>${mr('x→0')}</m:lim></m:limLow>`, mr('x'))), 'Hisoblang: lim_(x→0) x');
    assert.equal(await m(func(idx(mr('log'), mr('2')), mr('8'))), 'Hisoblang: log₂ 8');
    assert.equal(await m(pow(brackets(frac(mr('a+b'), mr('c'))), mr('2')) + brackets(mr('x'), '|', '|')), 'Hisoblang: ((a+b)/(c))²|x|');
    assert.equal(await m(pow(frac(mr('1'), mr('2')), mr('3'))), 'Hisoblang: ((1)/(2))³', 'butun kasrning darajasi');
  });

  test("o'qilgan formula savolni tekshiruvga tushirmaydi", async () => {
    const r = await parse(pRuns([run('1. Hisoblang: '), math(frac(mr('1'), mr('2')) + mr('+x'))]) + OPTIONS);
    assert.deepEqual([r.questions[0].question, r.questions[0].needsReview, r.questions[0].correctAnswer], ['Hisoblang: (1)/(2)+x', false, 1]);
  });

  test("matnga aylanmagani: [formula], savol egasini kutadi, to'g'ri javob esa yo'qolmaydi", async () => {
    for (const hard of [brackets(matrix), `<m:acc><m:accPr><m:chr m:val="⃗"/></m:accPr><m:e>${mr('AB')}</m:e></m:acc>`, '<m:yangiTur><m:e/></m:yangiTur>']) {
      const r = await parse(pRuns([run('1. Toping: '), math(hard)]) + OPTIONS);
      const [q] = r.questions;
      assert.deepEqual([q.question, q.needsReview, q.reviewReason, q.correctAnswer], ['Toping: [formula]', true, 'formula', 1]);
      assert.match(q.sourceText!, /\[formula\][\s\S]*Javob: B/);
      assert.deepEqual([r.validQuestions, r.needsReviewCount], [0, 1]);
    }
    const old = await parse(pRuns([run('1. Toping: '), MATHTYPE]) + OPTIONS);
    assert.deepEqual([old.questions[0].question, old.questions[0].reviewReason], ['Toping: [formula]', 'formula'], 'MathType va Equation 3.0');
  });

  test('formulali variantlar: hammasi joyida, birortasi tushib qolmaydi', async () => {
    const r = await parse(p('1. Yarmi qaysi?') + pRuns([run('A) '), math(frac(mr('1'), mr('2')))]) + pRuns([run('B) '), math(frac(mr('1'), mr('3')))]) + p('Javob: A'));
    assert.deepEqual([r.questions[0].options, r.questions[0].correctAnswer], [['(1)/(2)', '(1)/(3)'], 0]);
  });

  test("juda chuqur formula o'qishni to'xtatib qo'ymaydi", async () => {
    let deep = mr('x');
    for (let i = 0; i < 20_000; i++) deep = `<m:box><m:e>${deep}</m:e></m:box>`;
    assert.equal(await m(deep), 'Hisoblang: [formula]');
  });

  test('mammoth zaxirasida ham formula va daraja bor', async () => {
    // HEMIS yozuvi yo'q: matn mammoth orqali olinadi
    const text = await extractTextByKind(await docx(pRuns([run('Birinchi mavzu haqida uzun matn, 10'), sup('5'), run(' va '), math(frac(mr('1'), mr('2')))]) + pRuns([math(matrix)])), 'docx');
    assert.match(text, /10⁵ va \(1\)\/\(2\)/);
    assert.match(text, /\[formula\]/);
  });
});

describe('F0.3 rasm', () => {
  const check = async (body: string, question: string, options = ['bir', 'ikki']) => {
    const r = await parse(body);
    assert.deepEqual(r.questions.map((q) => [q.question, q.options, q.needsReview, q.reviewReason, q.correctAnswer]), [[question, options, true, 'image', 1]]);
  };

  test('savoldagi rasm: qator ichida, alohida abzatsda, eski Word rasmi, chizilgan shakl', async () => {
    await check(pRuns([run('1. Rasmda nima bor?'), PICTURE]) + OPTIONS, 'Rasmda nima bor? [rasm]');
    await check(p('1. Rasmda nima bor?') + pRuns([PICTURE]) + OPTIONS, 'Rasmda nima bor? [rasm]');
    await check(pRuns([run('1. Rasmda nima bor?'), OLD_PICTURE]) + OPTIONS, 'Rasmda nima bor? [rasm]');
    await check(pRuns([run('1. Shakl nomi?'), SHAPE]) + OPTIONS, 'Shakl nomi? [rasm]');
    await check(pRuns([run('1. '), PICTURE]) + OPTIONS, '[rasm]');
    await check(pRuns([PICTURE, SHAPE, run('1. Rasmda nima bor?')]) + OPTIONS, 'Rasmda nima bor? [rasm]'); // matn ustida suzib turgan rasm
  });

  test('variantdagi rasm: variant tushib qolmaydi', async () => {
    await check(p('1. Qaysi biri doira?') + pRuns([run('A) '), PICTURE]) + pRuns([run('B) '), PICTURE]) + p('Javob: B'), 'Qaysi biri doira?', ['[rasm]', '[rasm]']);
    const symbol = await parse([p('++++'), p('Qaysi biri doira?'), p('===='), pRuns([run('#'), PICTURE]), p('===='), p('kvadrat')].join(''));
    assert.deepEqual([symbol.questions[0].options, symbol.questions[0].correctAnswer, symbol.questions[0].reviewReason], [['[rasm]', 'kvadrat'], 0, 'image']);
  });

  test('jadvaldagi rasm: alohida katakda, savol katagida va variantlarda', async () => {
    const cell = (x: string) => `<w:tc>${x}</w:tc>`;
    const tbl = (...rows: string[][]) => `<w:tbl>${rows.map((r) => `<w:tr>${r.map(cell).join('')}</w:tr>`).join('')}</w:tbl>`;
    // Chapda savol va variantlar, o'ngda rasm (yoki aksincha): rasm shu qatordagi savolga tegishli
    await check(tbl([p('1. Nima bu?') + OPTIONS, pRuns([PICTURE])]), 'Nima bu? [rasm]');
    await check(tbl([pRuns([PICTURE]), p('1. Nima bu?') + OPTIONS]), 'Nima bu? [rasm]');
    await check(tbl([p('1'), pRuns([run('Nima bu?'), PICTURE]), p('bir'), p('ikki'), p('uch'), p('B')]), 'Nima bu? [rasm]', ['bir', 'ikki', 'uch']);
    await check(tbl([p('Doira qaysi?'), pRuns([PICTURE]), pRuns([PICTURE]), pRuns([PICTURE]), p('B')]), 'Doira qaysi?', ['[rasm]', '[rasm]', '[rasm]']);
  });

  test("javobi ham noaniq bo'lsa, taxmin qilinmaydi", async () => {
    const [q] = (await parse(pRuns([run('1. Nima bu?'), PICTURE]) + p('A) bir') + p('B) ikki'))).questions;
    assert.deepEqual([q.correctAnswer, q.needsReview, q.reviewReason], [-1, true, 'image']);
  });

  test("ajratuvchi chiziq rasm emas, bitta joydagi bir necha rasm bitta belgi", async () => {
    const r = await parse(pRuns([run('1. Savol?'), RULE]) + OPTIONS + pRuns([run('2. Rasmlar?'), PICTURE, PICTURE, SHAPE]) + OPTIONS);
    assert.deepEqual(r.questions.map((q) => [q.question, q.needsReview]), [['Savol?', false], ['Rasmlar? [rasm]', true]]);
  });

  test("matnli ramka rasm emas: savol matni ham, ramkadagi matn ham bir martadan qoladi", async () => {
    // Word ramkani savol abzatsining ichiga yozadi va matnini ikki marta takrorlaydi (yangi va eski shaklda)
    const r = await parse(pRuns([textBox(p('Ramkadagi matn')), run('1. 10'), sup('5'), run(' nechaga teng?')]) + OPTIONS);
    assert.deepEqual([r.questions[0].question, r.questions[0].needsReview], ['10⁵ nechaga teng? Ramkadagi matn', false]);
    const boxed = await parse(pRuns([textBox(p('1. Birinchi?') + OPTIONS + p('2. Ikkinchi?') + OPTIONS)]));
    assert.deepEqual(boxed.questions.map((q) => [q.question, q.options, q.needsReview]), [['Birinchi?', ['bir', 'ikki'], false], ['Ikkinchi?', ['bir', 'ikki'], false]]);
    const withPicture = await parse(pRuns([run('1. Nima bu?'), textBox(pRuns([PICTURE]) + p('1-rasm'))]) + OPTIONS);
    assert.deepEqual([withPicture.questions[0].question, withPicture.questions[0].reviewReason], ['Nima bu? [rasm] 1-rasm', 'image']);
  });

  test('faqat rasmdan iborat fayl: matn topilmadi', async () => {
    assert.equal(await extractTextByKind(await docx(pRuns([PICTURE]).repeat(8)), 'docx'), '');
  });

  test("yuklash natijasi: bitta qator, sababi bo'yicha", () => {
    const q = (reviewReason?: any) => ({ question: 'q', options: ['a', 'b'], correctAnswer: 0, needsReview: Boolean(reviewReason), reviewReason });
    assert.deepEqual(mediaNotes([q(), q('image'), q('image'), q('none')]), ['2 ta savolda rasm bor, ularni tekshiring.']);
    assert.deepEqual(mediaNotes([q('formula')]), ["1 ta savolda formula to'liq o'qilmadi, ularni tekshiring."]);
    assert.deepEqual(mediaNotes([q(), q('multiple')]), []);
  });

  test('PDF: rasm borligi aniqlanadi', () => {
    assert.equal(pdfHasImages(Buffer.from('%PDF-1.7\n5 0 obj\n<</Type /XObject\n/Subtype /Image /Width 8>>stream\n')), true);
    assert.equal(pdfHasImages(Buffer.from('%PDF-1.7\n5 0 obj\n<</Type/XObject/Subtype/Image/Width 8>>stream\n')), true);
    assert.equal(pdfHasImages(Buffer.from('%PDF-1.7\n5 0 obj\n<</Type /XObject /Subtype /Form /Resources <</ProcSet [/PDF /ImageC]>> >>stream\n')), false);
  });
});

describe("belgisiz fayl avvalgidek o'qiladi", () => {
  test("matn harfma-harf o'sha, kesh versiyasi oshgan", async () => {
    const body = p('1. Oddiy savol?') + p("A) bir", { bold: true }) + p('B) ikki') + p('') + table([['2', 'Jadval?', 'a', 'b', 'c', 'B']]) + p('3. x < y') + p('A) ha') + p("B) yo'q") + p('Javob: A');
    assert.equal((await extractDocxText(await buildDocx(body))).text, "1. Oddiy savol?\n*A) bir\nB) ikki\n\n2. Jadval?\nA) a\nB) b\nC) c\nJavob: B\n\n3. x < y\nA) ha\nB) yo'q\nJavob: A");
    assert.ok(PARSER_VERSION >= 3);
  });
});
