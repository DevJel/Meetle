import { useMemo } from 'react';

interface SafeEmailHtmlFrameProps {
  html: string;
  title?: string;
  className?: string;
  minHeight?: number;
}

/**
 * Sandboxed email preview renderer.
 * Uses `<iframe sandbox="" srcDoc={...}>` with zero script/origin privileges so
 * arbitrary or pasted HTML email markup can never execute JavaScript or touch
 * the parent app's DOM or session tokens.
 */
export function SafeEmailHtmlFrame({
  html,
  title = 'Email preview',
  className = '',
  minHeight = 360,
}: SafeEmailHtmlFrameProps) {
  const srcDoc = useMemo(() => {
    const body = (html || '').trim();
    const isFullDoc = /<\s*html\b/i.test(body) || /<\s*body\b/i.test(body);
    if (isFullDoc) return body;
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width,initial-scale=1.0" />
<style>
  html, body {
    margin: 0;
    padding: 16px;
    background: #ffffff;
    color: #101613;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
    font-size: 14px;
    line-height: 1.6;
    word-break: break-word;
  }
  img { max-width: 100%; height: auto; }
  a { color: #1a9e6a; }
  table { max-width: 100%; }
</style>
</head>
<body>${body || '<p style="color:#66706a;">No HTML content yet.</p>'}</body>
</html>`;
  }, [html]);

  return (
    <iframe
      title={title}
      sandbox=""
      srcDoc={srcDoc}
      style={{ minHeight }}
      className={`w-full rounded-xl border border-[var(--line)] bg-white ${className}`}
    />
  );
}

/**
 * Quick HTML snippet blocks users can insert into emails, templates, or campaigns.
 */
export const EMAIL_HTML_SNIPPETS: Array<{ id: string; label: string; html: string }> = [
  {
    id: 'heading',
    label: 'Heading',
    html: `\n<h2 style="margin:0 0 12px 0;font-size:22px;font-weight:800;color:#101613;">Section heading</h2>\n`,
  },
  {
    id: 'button',
    label: 'CTA Button',
    html: `\n<p style="margin:20px 0;">\n  <a href="https://meetle.app" style="display:inline-block;background:#1a9e6a;color:#ffffff;text-decoration:none;font-size:14px;font-weight:700;padding:12px 22px;border-radius:10px;">Book a meeting</a>\n</p>\n`,
  },
  {
    id: 'callout',
    label: 'Callout Box',
    html: `\n<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f8faf7;border:1px solid #e2e8e0;border-left:4px solid #1a9e6a;border-radius:10px;margin:18px 0;">\n  <tr><td style="padding:14px 16px;font-size:14px;color:#333d37;"><strong>Key highlight:</strong> Add your announcement or reminder here.</td></tr>\n</table>\n`,
  },
  {
    id: 'two-col',
    label: '2-Column Grid',
    html: `\n<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0;">\n  <tr>\n    <td width="50%" style="padding-right:8px;vertical-align:top;">\n      <div style="background:#f8faf7;border:1px solid #e2e8e0;border-radius:10px;padding:14px;">\n        <strong style="display:block;margin-bottom:4px;color:#101613;">Column one</strong>\n        <span style="font-size:13px;color:#555;">Short summary text.</span>\n      </div>\n    </td>\n    <td width="50%" style="padding-left:8px;vertical-align:top;">\n      <div style="background:#f8faf7;border:1px solid #e2e8e0;border-radius:10px;padding:14px;">\n        <strong style="display:block;margin-bottom:4px;color:#101613;">Column two</strong>\n        <span style="font-size:13px;color:#555;">Short summary text.</span>\n      </div>\n    </td>\n  </tr>\n</table>\n`,
  },
  {
    id: 'divider',
    label: 'Divider',
    html: `\n<hr style="border:none;border-top:1px solid #e2e8e0;margin:22px 0;" />\n`,
  },
  {
    id: 'image',
    label: 'Image Banner',
    html: `\n<p style="margin:16px 0;"><img src="https://placehold.co/600x220/e8f5ee/1a9e6a?text=Your+Banner" alt="Campaign banner" style="width:100%;max-width:600px;border-radius:12px;display:block;" /></p>\n`,
  },
];

export const EMAIL_MERGE_TAGS = [
  '{{first_name}}',
  '{{name}}',
  '{{company}}',
  '{{email}}',
  '{{workspace}}',
];
