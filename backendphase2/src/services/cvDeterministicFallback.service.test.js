import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  extractDeterministicResumeData,
  parseResumeSections,
} from './cvDeterministicFallback.service.js';
import { extractResumeName } from './cvParsing.service.js';

describe('cvDeterministicFallback.service', () => {
  it('extracts structured fields from an English engineering resume accurately and fast', () => {
    const cv = `
Asha Mehta
Senior Software Engineer
Email: asha.mehta@example.com
Phone: +91 98765 43210
Location: Bengaluru, Karnataka, India
LinkedIn: https://linkedin.com/in/asha-mehta
GitHub: https://github.com/ashamehta
Portfolio: https://ashamehta.dev
Current CTC: ₹18 LPA
Expected CTC: ₹24 LPA
Notice Period: 30 days

Summary
Full-stack engineer specializing in distributed Node.js and React platforms.

Work Experience
Senior Software Engineer | TechNova Solutions | Jan 2022 - Present
- Built microservices using Node.js, TypeScript, and PostgreSQL
- Deployed Kubernetes clusters on AWS

Software Engineer | CloudPeak Labs | Jun 2019 - Dec 2021
- Developed React and Next.js dashboards

Education
B.Tech in Computer Science | IIT Bombay | 2015 - 2019
CGPA: 8.7/10

Technical Skills
React, Next.js, TypeScript, Node.js, PostgreSQL, Redis, Docker, Kubernetes, AWS

Certifications
- AWS Certified Solutions Architect
- Certified Kubernetes Administrator

Languages
English (Fluent), Hindi (Native), Kannada (Basic)
`;

    const out = extractDeterministicResumeData(cv, 'Asha_Mehta_CV.pdf', {
      extractName: extractResumeName,
    });
    const t0 = performance.now();
    for (let i = 0; i < 10; i += 1) {
      extractDeterministicResumeData(cv, 'Asha_Mehta_CV.pdf', {
        extractName: extractResumeName,
      });
    }
    const avgMs = (performance.now() - t0) / 10;

    assert.equal(out.firstName, 'Asha');
    assert.equal(out.lastName, 'Mehta');
    assert.equal(out.email, 'asha.mehta@example.com');
    assert.equal(out.phone, '+91 98765 43210');
    assert.equal(out.city, 'Bengaluru');
    assert.equal(out.state, 'Karnataka');
    assert.equal(out.country, 'India');
    assert.equal(out.linkedinUrl, 'https://linkedin.com/in/asha-mehta');
    assert.equal(out.githubUrl, 'https://github.com/ashamehta');
    assert.equal(out.website, 'https://ashamehta.dev');
    assert.equal(out.currentSalary, 1800000);
    assert.equal(out.expectedSalary, 2400000);
    assert.equal(out.currency, 'INR');
    assert.equal(out.noticePeriodInDays, 30);

    assert.equal(out.workExperienceEntries.length, 2);
    assert.equal(out.currentCompany, 'TechNova Solutions');
    assert.equal(out.currentDesignation, 'Senior Software Engineer');
    assert.ok(out.workExperienceEntries[0].responsibilities.length >= 2);
    assert.ok(out.experience >= 6 && out.experience <= 10, `expected >=6 years, got ${out.experience}`);

    assert.equal(out.educationEntries.length, 1);
    assert.match(out.educationEntries[0].qualification, /B\.Tech/i);
    assert.match(out.educationEntries[0].instituteName, /IIT Bombay/i);
    assert.equal(out.educationEntries[0].startYear, '2015');
    assert.equal(out.educationEntries[0].endYear, '2019');

    assert.ok(out.skills.includes('React'));
    assert.ok(out.skills.includes('TypeScript'));
    assert.ok(out.skills.includes('Kubernetes'));
    assert.ok(out.certifications.length >= 2);
    assert.deepEqual(out.languages, ['English', 'Hindi', 'Kannada']);
    assert.equal(out.languageProficiency[0].proficiency, 'Fluent');
    assert.equal(out.sourceLanguage, 'en');
    assert.ok(avgMs < 25, `expected fast deterministic parse (<25ms avg), took ${avgMs.toFixed(2)}ms`);
  });

  it('extracts structured fields from a French Cameroon resume (FR + XAF + +237)', () => {
    const cv = `
Jean Luc Kamdem
Comptable Senior
Courriel : jeanluc.kamdem@cm-mail.com
Téléphone : +237 6 99 45 12 89
Adresse : Douala, Cameroun
Nationalité : Camerounaise
Salaire souhaité : 850000 XAF
Préavis : 1 mois

Profil
Professionnel de la finance avec 7 ans d'expérience en comptabilité OHADA et paie.

Expérience professionnelle
Chef Comptable | Africa Access SARL | Mars 2020 - Présent
- Gestion de la comptabilité générale et fiscale
- Préparation de la paie mensuelle et déclarations CNPS

Comptable | Groupe Littoral SA | Jan 2018 - Fév 2020
- Suivi bancaire et reporting financier

Formation
Master en Finance et Comptabilité | Université de Douala | 2015 - 2017
Licence en Gestion | Université de Yaoundé | 2012 - 2015

Compétences
OHADA, Paie, Fiscalité, Excel, Sage, Audit, Reporting financier

Langues
Français (Natif), Anglais (Courant)
`;

    const out = extractDeterministicResumeData(cv, 'CV_JeanLuc_Kamdem.pdf', {
      extractName: extractResumeName,
    });

    assert.equal(out.firstName, 'Jean');
    assert.equal(out.lastName, 'Luc Kamdem');
    assert.equal(out.email, 'jeanluc.kamdem@cm-mail.com');
    assert.equal(out.phone, '+237 6 99 45 12 89');
    assert.equal(out.city, 'Douala');
    assert.equal(out.country, 'Cameroon');
    assert.equal(out.nationality, 'Camerounaise');
    assert.equal(out.expectedSalary, 850000);
    assert.equal(out.currency, 'XAF');
    assert.equal(out.noticePeriodInDays, 30);
    assert.equal(out.experience, 7);
    assert.equal(out.workExperienceEntries.length, 2);
    assert.equal(out.currentCompany, 'Africa Access SARL');
    assert.equal(out.educationEntries.length, 2);
    assert.ok(out.skills.includes('OHADA'));
    assert.ok(out.skills.includes('Sage'));
    assert.ok(out.skills.includes('Paie'));
    assert.deepEqual(out.languages, ['French', 'English']);
    assert.equal(out.sourceLanguage, 'fr');
  });

  it('ignores year ranges as phone numbers and merges overlapping job dates', () => {
    const cv = `
Rahul Iyer
Operations Manager
rahul.iyer@example.com
Mumbai, India

Experience
Operations Manager | Alpha Corp | 2020 - 2024
Team Lead | Beta Ltd | 2021 - 2023

Education
MBA | NMIMS | 2016 - 2018
`;
    const out = extractDeterministicResumeData(cv, 'rahul.pdf', {
      extractName: extractResumeName,
    });

    assert.equal(out.phone, '');
    assert.deepEqual(out.rawPhonesFound, []);
    // 2020-2024 overlaps 2021-2023 -> 5 years (60 months inclusive), NOT 8 years
    assert.equal(out.experience, 5);
    assert.equal(out.educationEntries.length, 1);
  });

  it('does not split sections prematurely on uppercase acronyms like MBA/AWS/CRM', () => {
    const sections = parseResumeSections(`
Summary
Strong leader with hands-on skills.
AWS
CRM
MBA

Education
MBA | HEC Paris | 2018 - 2020
`);
    assert.ok(sections.summary.includes('Strong leader'));
    assert.ok(sections.summary.includes('AWS'));
    assert.ok(sections.education.includes('HEC Paris'));
  });
});
