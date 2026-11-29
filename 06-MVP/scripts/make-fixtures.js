'use strict';

/**
 * 生成合成 PDF fixture（仅在开发/测试使用）：
 * - 6 篇可抽取文本的多页中英文 PDF（中文字体可用时用真实中文；不可用时用英文占位并在 manifest 说明）；
 * - 1 篇无文本层「扫描件」模拟；
 * - 1 个损坏 PDF；
 * - 可选：1 个加密 PDF（pdfkit 支持加密时生成并校验）；
 * - 1 个假 .caj 文件，用于入口拒绝测试。
 *
 * 用法：node scripts/make-fixtures.js
 * 输出：06-MVP/tests/fixtures/
 */

const fs = require('node:fs');
const path = require('node:path');

const OUT_DIR = path.join(__dirname, '..', 'tests', 'fixtures');
const MANIFEST = path.join(OUT_DIR, 'manifest.json');

let PDFDocument = null;
try {
  // devDependency；未安装时回退到最小 PDF 原始语法（仅英文）
  PDFDocument = require('pdfkit');
} catch {
  PDFDocument = null;
}

function findChineseFont() {
  const candidates = [
    'C:\\Windows\\Fonts\\simhei.ttf',
    'C:\\Windows\\Fonts\\simhei_0.ttf',
    'C:\\Windows\\Fonts\\simkai.ttf',
    'C:\\Windows\\Fonts\\simsun.ttf',
    'C:\\Windows\\Fonts\\Deng.ttf',
    'C:\\Windows\\Fonts\\华文细黑.ttf',
    'C:\\Windows\\Fonts\\华文中宋.ttf',
    'C:\\Windows\\Fonts\\楷体_GB2312.ttf',
    'C:\\Windows\\Fonts\\msyh.ttc',
    'C:\\Windows\\Fonts\\simsun.ttc'
  ];
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch {
      /* 忽略 */
    }
  }
  return null;
}

const ZH_PAGES = {
  '01-chinese-multipage.pdf': [
    [
      '工程企业数字化转型与项目韧性研究',
      '作者：张三、李四　2024　《工程管理学报》',
      '摘要：本文研究数字化转型对中小工程企业项目韧性的影响。',
      '研究问题：数字化转型深度如何影响项目韧性？组织冗余是否具有调节作用？',
      '理论框架：基于动态能力理论构建数字化深度、组织冗余与项目韧性模型。',
      '研究方法：采用问卷调查与偏最小二乘结构方程模型进行实证检验。',
      '样本数据：收集长三角地区 180 家中小工程企业的问卷数据。'
    ],
    [
      '研究结果：数字化深度显著提升项目韧性，组织冗余起正向调节作用。',
      '结论：工程企业应同步推进数字化投入与组织冗余建设。',
      '局限性：样本仅覆盖长三角地区，横截面设计难以识别长期效应。',
      '未来研究：未来可采用纵向数据进一步检验数字化转型的长期影响。'
    ],
    [
      '讨论：本文的变量测量基于自评量表，可能存在共同方法偏差。',
      '未来研究：未来研究可比较不同区域的制度环境差异。'
    ]
  ],
  '03-chinese-case.pdf': [
    [
      'BIM 应用与工程项目绩效：多案例比较',
      '作者：王五　2022　《建筑经济》',
      '摘要：本文比较多个工程项目中 BIM 应用与项目绩效的关系。',
      '研究问题：BIM 应用在何种边界条件下提升项目绩效？',
      '理论框架：构建 BIM 应用强度、项目复杂性与项目绩效的分析框架。',
      '研究方法：采用多案例比较研究，访谈 12 位项目经理。',
      '样本数据：选取 6 个房建工程项目作为案例样本。'
    ],
    [
      '研究结果：BIM 应用显著提升复杂项目的绩效。',
      '结论：项目复杂性是 BIM 绩效效应的重要边界条件。',
      '局限性：案例数量较少，结论的外部效度有限。',
      '未来研究：未来可开展大样本问卷检验边界条件。'
    ]
  ],
  '05-chinese-experiment.pdf': [
    [
      '中小施工企业数字化投入的纵向追踪研究',
      '作者：赵六　2021　《工程管理学报》',
      '摘要：本文追踪中小施工企业数字化投入与长期绩效的关系。',
      '研究问题：数字化投入如何通过组织学习影响中小施工企业的长期绩效？',
      '理论框架：以数字化投入为自变量、长期绩效为因变量，组织学习为中介变量。',
      '研究方法：采用三年面板数据与准实验设计进行检验。',
      '样本数据：收集 45 家中小施工企业三年的面板数据。'
    ],
    [
      '研究结果：数字化投入显著提升长期绩效，组织学习起中介作用。',
      '结论：中小施工企业应持续投入数字化并加强组织学习。',
      '局限性：样本流失率较高，测量口径存在差异。',
      '未来研究：未来研究可结合案例访谈解释机制。'
    ]
  ]
};

const EN_PAGES = {
  '01-chinese-multipage.pdf': [
    [
      'Digital Transformation and Project Resilience in Construction Firms',
      'Authors: Zhang San, Li Si',
      'Year: 2024',
      'Journal of Engineering Management',
      'Abstract: This study examines the effect of digital transformation on project resilience in small and medium construction firms.',
      'Research question: How does digital transformation depth affect project resilience, and does organizational slack moderate the relationship?',
      'Theoretical framework: Based on dynamic capabilities theory, the study builds a model of digital depth, organizational slack, and project resilience.',
      'Method: We conducted a survey and used partial least squares structural equation modeling.',
      'Sample and data: Survey data were collected from 180 construction firms in the Yangtze River Delta.'
    ],
    [
      'Results: Digital transformation significantly improves project resilience, and organizational slack has a positive moderating effect.',
      'Conclusion: Construction firms should develop digital investment and organizational slack together.',
      'Limitations: The sample covers only the Yangtze River Delta and the cross-sectional design limits long-term inference.',
      'Future research: Future research should use longitudinal data to test the long-term effects of digital transformation.'
    ],
    [
      'Discussion: The variables were measured with self-report scales, which may introduce common method bias.',
      'Future research: Future research could compare institutional environments across regions.'
    ]
  ],
  '03-chinese-case.pdf': [
    [
      'BIM Application and Project Performance: A Multiple-Case Comparison',
      'Authors: Wang Wu',
      'Year: 2022',
      'Journal of Construction Economics',
      'Abstract: This paper compares the relationship between BIM application and project performance across construction projects.',
      'Research question: Under what boundary conditions does BIM application improve project performance?',
      'Theoretical framework: The study builds an analytical framework of BIM intensity, project complexity, and project performance.',
      'Method: We used a multiple-case comparison and interviewed 12 project managers.',
      'Sample and data: Six building construction projects were selected as cases.'
    ],
    [
      'Results: BIM application significantly improves the performance of complex projects.',
      'Conclusion: Project complexity is an important boundary condition for the BIM performance effect.',
      'Limitations: The number of cases is small, which limits external validity.',
      'Future research: Future research should test the boundary conditions with a large-sample survey.'
    ]
  ],
  '05-chinese-experiment.pdf': [
    [
      'A Longitudinal Study of Digital Investment in Small Construction Firms',
      'Authors: Zhao Liu',
      'Year: 2021',
      'Journal of Engineering Management',
      'Abstract: This paper tracks the relationship between digital investment and long-term performance in small construction firms.',
      'Research question: How does digital investment affect long-term performance through organizational learning?',
      'Theoretical framework: Digital investment is the independent variable, long-term performance is the dependent variable, and organizational learning is the mediator.',
      'Method: We used three-year panel data and a quasi-experimental design.',
      'Sample and data: Three-year panel data were collected from 45 small construction firms.'
    ],
    [
      'Results: Digital investment significantly improves long-term performance, and organizational learning mediates the effect.',
      'Conclusion: Small construction firms should sustain digital investment and strengthen organizational learning.',
      'Limitations: Sample attrition is high and measurement approaches differ across waves.',
      'Future research: Future research could use case interviews to explain the mechanism.'
    ]
  ],
  '02-english-contradiction.pdf': [
    [
      'Digital Transformation and Project Performance in Construction Firms',
      'Authors: John Smith, Anna Lee',
      'Year: 2023',
      'Journal of Construction Management',
      'Abstract: This study examines the relationship between digital transformation and project performance.',
      'Research question: Does digital transformation improve project performance?',
      'Theoretical framework: This study uses dynamic capabilities theory and a model of digital capability, project complexity, and performance.',
      'Method: We conducted a survey of 120 construction firms and used regression analysis.',
      'Sample and data: Survey data were collected from 120 construction firms in the UK.'
    ],
    [
      'Results: Digital transformation has no significant effect on project performance after controlling for firm size.',
      'Conclusion: The findings show no significant relationship between digital transformation and project performance.',
      'Limitations: The cross-sectional design limits causal inference.',
      'Future research: Future research should use longitudinal data to test long-term effects.'
    ]
  ],
  '04-english-mixed.pdf': [
    [
      'Digital Twin for Risk Warning in Building Retrofitting Projects',
      'Authors: Emily Brown, David Chen',
      'Year: 2022',
      'Conference on Construction Innovation',
      'Abstract: This paper explores digital twin applications for risk warning in building retrofitting.',
      'Research question: How can digital twin support risk warning in building retrofitting projects?',
      'Theoretical framework: The study builds a framework of digital twin capability, data governance, and risk warning performance.',
      'Method: We used a case study and expert interviews in three retrofitting projects.',
      'Sample and data: Three retrofitting projects and twelve expert interviews provided the data.'
    ],
    [
      'Results: Digital twin improves risk identification and warning performance in retrofitting projects.',
      'Conclusion: Data governance is a key condition for digital twin risk warning.',
      'Limitations: The study relies on expert judgment and a small number of cases.',
      'Future research: Future research should test digital twin risk warning at scale.'
    ]
  ],
  '06-english-multipage.pdf': [
    [
      'Organizational Learning and Digital Investment in Small Construction Firms',
      'Authors: Michael Green, Sarah White',
      'Year: 2020',
      'Journal of Small Business Management',
      'Abstract: This study investigates how organizational learning mediates the effect of digital investment on firm performance.',
      'Research question: Does organizational learning mediate the relationship between digital investment and long-term performance?',
      'Theoretical framework: The study integrates organizational learning theory with a digital investment and performance model.',
      'Method: We conducted interviews and a grounded theory analysis with 24 SME managers.',
      'Sample and data: Interview data were collected from 24 managers in small construction firms.'
    ],
    [
      'Results: Organizational learning mediates the positive effect of digital investment on long-term performance.',
      'Conclusion: Digital investment should be combined with organizational learning practices.',
      'Limitations: The qualitative design limits statistical generalization.',
      'Future research: Future research should test the framework with a longitudinal survey.'
    ],
    [
      'Discussion: The study contributes to organizational learning theory in the construction context.',
      'Future research: Future research could compare small firms across countries.'
    ]
  ]
};

function writePdfKit(filePath, pages, options = {}) {
  return new Promise((resolve, reject) => {
    let doc;
    try {
      doc = new PDFDocument({
        size: 'A4',
        margins: { top: 50, bottom: 50, left: 50, right: 50 },
        autoFirstPage: false,
        ...(options.encrypt ? {
          userPassword: '123456',
          ownerPassword: '123456',
          // pdfkit 0.15.2 支持加密；AES-256 比默认 RC4 更易被现代 pdfjs 正确识别。
          pdfVersion: '1.7ext3'
        } : {})
      });
    } catch (err) {
      reject(err);
      return;
    }
    const stream = fs.createWriteStream(filePath);
    doc.pipe(stream);
    if (options.encrypt && typeof doc.encrypt === 'function') {
      try {
        doc.encrypt({ userPassword: '123456', ownerPassword: '123456' });
      } catch (err) {
        reject(err);
        return;
      }
    }
    try {
      for (const lines of pages) {
        doc.addPage();
        const useChinese = lines.some((line) => /[\u3400-\u9fff]/.test(line));
        if (useChinese && options.fontPath) {
          doc.font(options.fontPath).fontSize(11);
        } else {
          doc.font('Helvetica').fontSize(11);
        }
        for (const line of lines) {
          doc.text(line, { lineGap: 5 });
        }
      }
      doc.end();
    } catch (err) {
      reject(err);
      return;
    }
    stream.on('finish', () => resolve());
    stream.on('error', reject);
    doc.on('error', reject);
  });
}

function pdfEscape(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

/**
 * 最小 PDF 原始语法（仅 ASCII/Helvetica），用于 pdfkit 不可用时回退。
 */
function writeRawPdf(filePath, pages) {
  const objects = [];
  const pageCount = pages.length;
  const pageObjectStart = 4;
  const pageIds = [];
  for (let i = 0; i < pageCount; i += 1) {
    pageIds.push(pageObjectStart + i * 2);
  }
  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  objects.push(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageCount} >>`);
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  for (let i = 0; i < pageCount; i += 1) {
    const contentId = pageIds[i] + 1;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`);
    let content = 'BT\n/F1 11 Tf\n14 TL\n50 790 Td\n';
    for (const line of pages[i]) {
      content += `(${pdfEscape(line)}) Tj\nT*\n`;
    }
    content += 'ET\n';
    objects.push(`<< /Length ${Buffer.byteLength(content, 'ascii')} >>\nstream\n${content}endstream`);
  }
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(Buffer.byteLength(pdf, 'ascii'));
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'ascii');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  fs.writeFileSync(filePath, pdf, 'ascii');
}

async function writeScannedNoTextPdf(filePath) {
  if (!PDFDocument) {
    writeRawPdf(filePath, [[]]);
    return;
  }
  await new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', autoFirstPage: false });
    const stream = fs.createWriteStream(filePath);
    doc.pipe(stream);
    doc.addPage();
    const gradient = doc.linearGradient(50, 50, 545, 792);
    gradient.stop(0, '#e5e7eb').stop(1, '#9ca3af');
    doc.rect(50, 50, 495, 742).fill(gradient);
    for (let i = 0; i < 24; i += 1) {
      const y = 80 + i * 28;
      doc.rect(70 + (i % 5) * 6, y, 420 - (i % 4) * 30, 6).fill('#6b7280');
    }
    doc.end();
    stream.on('finish', () => resolve());
    stream.on('error', reject);
    doc.on('error', reject);
  });
}

async function maybeWriteEncrypted(filePath) {
  if (!PDFDocument) return false;
  try {
    await writePdfKit(filePath, [['Encrypted fixture for password detection.', 'This page should require a password.']], {
      encrypt: true
    });
    // 用真实解析器确认 pdfjs 会报加密错误，否则删除，避免误当正常样本。
    const { parsePdf } = require('../lib/pdf');
    try {
      await parsePdf(filePath);
      fs.unlinkSync(filePath);
      return false;
    } catch (err) {
      if (err && err.code === 'E_PDF_ENCRYPTED') return true;
      try { fs.unlinkSync(filePath); } catch { /* 忽略 */ }
      return false;
    }
  } catch {
    try { fs.unlinkSync(filePath); } catch { /* 忽略 */ }
    return false;
  }
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const fontPath = findChineseFont();
  const files = [];
  const allNames = [
    '01-chinese-multipage.pdf', '02-english-contradiction.pdf', '03-chinese-case.pdf',
    '04-english-mixed.pdf', '05-chinese-experiment.pdf', '06-english-multipage.pdf',
    'scanned-simulation.pdf', 'corrupt.pdf', 'encrypted.pdf', 'fake-paper.caj'
  ];
  for (const name of allNames) {
    try { fs.unlinkSync(path.join(OUT_DIR, name)); } catch { /* 忽略 */ }
  }
  try { fs.unlinkSync(MANIFEST); } catch { /* 忽略 */ }

  let chineseSupported = Boolean(PDFDocument && fontPath);
  if (PDFDocument) {
    for (const [name, zhPages] of Object.entries(ZH_PAGES)) {
      const filePath = path.join(OUT_DIR, name);
      try {
        if (chineseSupported && fontPath) {
          await writePdfKit(filePath, zhPages, { fontPath });
        } else {
          await writePdfKit(filePath, EN_PAGES[name], {});
          chineseSupported = false;
        }
        files.push({
          file: name,
          kind: 'text',
          language: chineseSupported && ZH_PAGES[name] ? 'zh' : 'en',
          chinese_placeholder: !(chineseSupported && ZH_PAGES[name]),
          pages: zhPages.length,
          expect: 'parsed'
        });
      } catch {
        // 中文字体不被 pdfkit 接受时回退英文占位
        await writePdfKit(filePath, EN_PAGES[name], {});
        chineseSupported = false;
        files.push({
          file: name,
          kind: 'text',
          language: 'en',
          chinese_placeholder: true,
          pages: EN_PAGES[name].length,
          expect: 'parsed'
        });
      }
    }
    for (const name of ['02-english-contradiction.pdf', '04-english-mixed.pdf', '06-english-multipage.pdf']) {
      const pages = EN_PAGES[name];
      await writePdfKit(path.join(OUT_DIR, name), pages, {});
      files.push({ file: name, kind: 'text', language: 'en', pages: pages.length, expect: 'parsed' });
    }
  } else {
    // pdfkit 不可用：全部使用英文内容 + 最小 PDF 原始语法
    for (const [name, pages] of Object.entries(EN_PAGES)) {
      writeRawPdf(path.join(OUT_DIR, name), pages);
      files.push({
        file: name,
        kind: 'text',
        language: 'en',
        chinese_placeholder: name.startsWith('01') || name.startsWith('03') || name.startsWith('05'),
        pages: pages.length,
        expect: 'parsed'
      });
    }
    chineseSupported = false;
  }

  try {
    await writeScannedNoTextPdf(path.join(OUT_DIR, 'scanned-simulation.pdf'));
  } catch {
    writeRawPdf(path.join(OUT_DIR, 'scanned-simulation.pdf'), [[]]);
  }
  files.push({
    file: 'scanned-simulation.pdf',
    kind: 'scanned',
    language: 'none',
    pages: 1,
    expect: 'E_PDF_NO_TEXT'
  });

  fs.writeFileSync(
    path.join(OUT_DIR, 'corrupt.pdf'),
    '%PDF-1.4\nThis file is intentionally corrupted and has no valid xref table.\n%%EOF\n',
    'binary'
  );
  files.push({
    file: 'corrupt.pdf',
    kind: 'corrupt',
    language: 'none',
    pages: null,
    expect: 'E_PDF_CORRUPT'
  });

  const encrypted = await maybeWriteEncrypted(path.join(OUT_DIR, 'encrypted.pdf'));
  if (encrypted) {
    files.push({
      file: 'encrypted.pdf',
      kind: 'encrypted',
      language: 'en',
      pages: null,
      expect: 'E_PDF_ENCRYPTED'
    });
  }

  fs.writeFileSync(
    path.join(OUT_DIR, 'fake-paper.caj'),
    'This is a fake CAJ file used to test the entry rejection. Convert CAJ to PDF before upload.\n',
    'utf8'
  );
  files.push({
    file: 'fake-paper.caj',
    kind: 'caj',
    language: 'none',
    pages: null,
    expect: 'E_CAJ'
  });

  const manifest = {
    generated_at: new Date().toISOString(),
    generator: PDFDocument ? 'pdfkit' : 'raw-pdf',
    chinese_supported: chineseSupported,
    chinese_note: chineseSupported
      ? '中文 fixture 使用本机中文字体嵌入；如换机器无字体，脚本会回退为英文占位。'
      : '当前机器未找到可用中文字体（或 pdfkit 不可用），中文样本使用英文占位；PDF 解析与证据校验逻辑不受影响。',
    files
  };
  fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2), 'utf8');
  console.log(`fixtures 已生成：${OUT_DIR}`);
  console.log(`生成器：${manifest.generator}；中文：${chineseSupported ? '可用' : '英文占位'}；共 ${files.length} 个样本`);
  for (const item of files) console.log(`- ${item.file}（${item.expect}）`);
}

main().catch((err) => {
  console.error(`fixtures 生成失败：${err && err.stack || err}`);
  process.exit(1);
});
