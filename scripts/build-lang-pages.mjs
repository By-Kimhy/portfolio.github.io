#!/usr/bin/env node
// Bakes text, metadata and structured data into /, /kh/ and /cn/ so crawlers
// that do not run JavaScript can read them. Also writes llms.txt and the
// sitemap dates.
//
// index.html is both the template and the English page. After editing it, a
// file in javaScript/lang/, or CERT_FILES, set UPDATED and run:
//   node scripts/build-lang-pages.mjs
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://by-kimhy.site";
const UPDATED = "2026-12-29";

const LANGS = {
  en: { dir: "", htmlLang: "en", locale: "en_US", url: `${SITE}/` },
  kh: { dir: "kh", htmlLang: "km", locale: "km_KH", url: `${SITE}/kh/` },
  cn: { dir: "cn", htmlLang: "zh-CN", locale: "zh_CN", url: `${SITE}/cn/` },
};

const SAME_AS = [
  "https://github.com/By-Kimhy",
  "https://www.linkedin.com/in/by-kimhy-83a9351aa/",
  "https://t.me/kimhy0325",
];

const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const write = (rel, text) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
  console.log(`wrote ${rel}`);
};

function loadPack(code) {
  const sandbox = { window: {} };
  vm.runInNewContext(read(`javaScript/lang/${code}.js`), sandbox);
  return sandbox.window.LANG_PACKS[code];
}

function loadCertFiles() {
  const m = read("javaScript/script.js").match(
    /const CERT_FILES = (\[[\s\S]*?\n\]);/,
  );
  if (!m) throw new Error("CERT_FILES not found in script.js");
  return vm.runInNewContext(m[1]);
}

const packs = Object.fromEntries(
  Object.keys(LANGS).map((code) => [code, loadPack(code)]),
);
const certFiles = loadCertFiles();

const esc = (s) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function lookup(pack, key) {
  const get = (p) => key.split(".").reduce((cur, part) => cur?.[part], p);
  const value = get(pack) ?? get(packs.en);
  if (typeof value !== "string") throw new Error("missing text: " + key);
  return value;
}

// Replace that fails loudly instead of silently leaving old content behind.
function swap(html, re, fn) {
  if (html.search(re) === -1) throw new Error("not found: " + re);
  return html.replace(re, fn);
}

function setMeta(html, attr, key, value) {
  const re = new RegExp(`(<meta\\s+${attr}="${key}"\\s+content=")[^"]*(")`);
  return swap(html, re, (_, a, b) => a + esc(value) + b);
}

// x-text="t('key')" and :alt / :aria-label="t('key')" get a static value too.
// Alpine writes the same value again when it starts.
function bakeText(html, pack) {
  const attrs = `(?:[^>"]|"[^"]*")*?`;
  return html
    .replace(
      new RegExp(
        `(<(\\w+)\\b${attrs}\\sx-text="(' ' \\+ )?t\\('([\\w.]+)'\\)"${attrs}>)[^<]*(</\\2>)`,
        "g",
      ),
      (_, open, _tag, space, key, close) =>
        open + (space ? " " : "") + esc(lookup(pack, key)) + close,
    )
    .replace(
      /(?:\s+(?:alt|aria-label)="[^"]*")?(\s+):(alt|aria-label)="t\('([\w.]+)'\)"/g,
      (_, ws, name, key) =>
        `${ws}${name}="${esc(lookup(pack, key))}"${ws}:${name}="t('${key}')"`,
    );
}

function certCard(file, i, pack) {
  const c = { ...packs.en.certs[file.id], ...pack.certs[file.id] };
  return `            <article
              class="reveal d${(i % 3) + 1} card-h group rounded-3xl overflow-hidden border border-ink/10 dark:border-white/10 bg-white/50 dark:bg-white/5"
            >
              <button
                type="button"
                class="cert-thumb relative w-full h-40 text-left"
                @click="openCert(certs[${i}])"
                aria-label="${esc(`${pack.edu.view}: ${c.title}`)}"
              >
                <img
                  src="${file.src}"
                  alt="${esc(c.alt)}"
                  loading="lazy"
                  class="absolute inset-0 w-full h-full object-cover object-top bg-paper"
                />
                <span
                  class="absolute inset-0 bg-accent/0 group-hover:bg-accent-dark/35 transition-colors"
                  aria-hidden="true"
                ></span>
                <span
                  class="absolute inset-0 flex items-center justify-center font-mono text-[11px] uppercase tracking-widest text-white opacity-0 group-hover:opacity-100 transition-opacity"
                >${esc(pack.edu.view)}</span>
              </button>
              <div class="p-5">
                <div class="flex items-center gap-2 mb-3">
                  <span class="font-mono text-[10px] uppercase tracking-widest text-accent-dark dark:text-accent">${esc(c.tag)}</span>
                  <span class="text-ink/25">/</span>
                  <span class="font-mono text-[10px] text-ink/40 dark:text-paper/40">${file.year}</span>
                </div>
                <h4 class="font-display font-bold text-lg mb-1">${esc(c.title)}</h4>
                <p class="text-sm text-ink/55 dark:text-paper/55">${esc(c.issuer)}</p>
                <p class="font-mono text-[11px] text-ink/40 dark:text-paper/40 mt-2">${esc(c.meta)}</p>
              </div>
            </article>
`;
}

function bakeCerts(html, pack) {
  return swap(
    html,
    /(<!-- build:certs -->\n)[\s\S]*?( *<!-- \/build:certs -->)/,
    (_, a, b) => a + certFiles.map((f, i) => certCard(f, i, pack)).join("") + b,
  );
}

function structuredData(pack, { url, htmlLang }) {
  const en = packs.en;
  const id = (name) => ({ "@id": `${SITE}/#${name}` });
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        ...id("website"),
        url: `${SITE}/`,
        name: "By Kimhy",
        alternateName: "Kimhy",
        description: pack.seo.description,
        inLanguage: htmlLang,
        publisher: id("person"),
      },
      {
        "@type": "Person",
        ...id("person"),
        name: "By Kimhy",
        givenName: "Kimhy",
        familyName: "By",
        alternateName: ["Kimhy", "Kimhy By", "ប៊ី គីមហ៊ី"],
        url: `${SITE}/`,
        image: `${SITE}/img/Profile.jpg`,
        jobTitle: "Full Stack Developer",
        description: pack.faq.items[0].a,
        email: "mailto:kimhyby99@gmail.com",
        address: {
          "@type": "PostalAddress",
          addressLocality: "Phnom Penh",
          addressCountry: "KH",
        },
        knowsLanguage: ["km", "en", "zh-CN"],
        alumniOf: [
          { "@type": "CollegeOrUniversity", name: "SETEC Institute" },
          {
            "@type": "EducationalOrganization",
            name: "IT Academy STEP Institute Cambodia",
          },
        ],
        hasCredential: [
          {
            "@type": "EducationalOccupationalCredential",
            name: `${en.edu.bachelor} in ${en.edu.major}`,
            credentialCategory: "degree",
            recognizedBy: {
              "@type": "CollegeOrUniversity",
              name: "SETEC Institute",
            },
          },
          ...certFiles.map((f) => ({
            "@type": "EducationalOccupationalCredential",
            name: en.certs[f.id].title,
            credentialCategory: "certificate",
            dateCreated: f.year,
            recognizedBy: {
              "@type": "Organization",
              name: en.certs[f.id].issuer,
            },
          })),
        ],
        knowsAbout: [
          "Full Stack Development",
          "HTML",
          "CSS",
          "JavaScript",
          "Vue.js",
          "React",
          "Next.js",
          "React Native",
          "Node.js",
          "Express",
          "PHP",
          "Laravel",
          "Bootstrap",
          "jQuery",
          "C++",
          "Cybersecurity",
        ],
        sameAs: SAME_AS,
      },
      {
        "@type": "ProfilePage",
        "@id": `${url}#webpage`,
        url,
        name: pack.seo.title,
        isPartOf: id("website"),
        about: id("person"),
        mainEntity: id("person"),
        inLanguage: htmlLang,
        dateModified: `${UPDATED}T00:00:00+07:00`,
      },
      {
        "@type": "FAQPage",
        "@id": `${url}#faq`,
        url: `${url}#faq`,
        name: pack.faq.title,
        inLanguage: htmlLang,
        isPartOf: { "@id": `${url}#webpage` },
        about: id("person"),
        mainEntity: pack.faq.items.map(({ q, a }) => ({
          "@type": "Question",
          name: q,
          acceptedAnswer: { "@type": "Answer", text: a },
        })),
      },
    ],
  };
}

function buildPage(template, code) {
  const cfg = LANGS[code];
  const pack = packs[code];
  const { title, description, og } = pack.seo;

  let html = bakeCerts(bakeText(template, pack), pack);
  html = swap(html, /(<html\s[^>]*?\slang=")[^"]*|(<html\s+lang=")[^"]*/, (_, a, b) => (a ?? b) + cfg.htmlLang);
  html = swap(html, /<title>[^<]*<\/title>/, () => `<title>${esc(title)}</title>`);
  html = swap(html, /(<link rel="canonical" href=")[^"]*/, (_, a) => a + cfg.url);
  html = setMeta(html, "name", "description", description);
  html = setMeta(html, "property", "og:title", title);
  html = setMeta(html, "property", "og:description", og);
  html = setMeta(html, "property", "og:url", cfg.url);
  html = setMeta(html, "name", "twitter:title", title);
  html = setMeta(html, "name", "twitter:description", description);

  const alternates = Object.values(LANGS)
    .filter((l) => l !== cfg)
    .map((l) => `\n    <meta property="og:locale:alternate" content="${l.locale}" />`)
    .join("");
  html = swap(
    html,
    /<meta property="og:locale" content="[^"]*" \/>(?:\s*<meta property="og:locale:alternate" content="[^"]*" \/>)*/,
    () => `<meta property="og:locale" content="${cfg.locale}" />${alternates}`,
  );

  const json = JSON.stringify(structuredData(pack, cfg), null, 2).replace(/</g, "\\u003c");
  return swap(
    html,
    /(<script id="ld-json" type="application\/ld\+json">)[\s\S]*?(<\/script>)/,
    (_, a, b) => `${a}\n${json}\n    ${b}`,
  );
}

function llmsTxt() {
  const { seo, faq, certs } = packs.en;
  return `# By Kimhy

> ${faq.items[0].a}

${seo.og}

## Facts

${faq.items.slice(1).map(({ q, a }) => `### ${q}\n\n${a}`).join("\n\n")}

## Certificates

${certFiles.map((f) => `- ${certs[f.id].title}, ${certs[f.id].issuer} (${f.year})`).join("\n")}

## Pages

- [Portfolio (English)](${LANGS.en.url})
- [Portfolio (Khmer)](${LANGS.kh.url})
- [Portfolio (Chinese)](${LANGS.cn.url})

## Profiles

- [GitHub](${SAME_AS[0]})
- [LinkedIn](${SAME_AS[1]})
- [Telegram](${SAME_AS[2]})
`;
}

const template = read("index.html");
for (const [code, cfg] of Object.entries(LANGS)) {
  write(path.join(cfg.dir, "index.html"), buildPage(template, code));
}
write("llms.txt", llmsTxt());
write(
  "sitemap.xml",
  read("sitemap.xml").replace(/<lastmod>[^<]*/g, `<lastmod>${UPDATED}`),
);
