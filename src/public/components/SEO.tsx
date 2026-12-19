import React, { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { supabase } from '../lib/supabase';
import { useI18n } from '../lib/i18n';

interface SEOProps {
  slug: string;
  // Used when neither seo_settings nor pages has a row for this slug.
  fallback?: SEOData;
}

interface SEOData {
  title_ko: string;
  title_en: string;
  description_ko: string;
  description_en: string;
  keywords_ko?: string;
  keywords_en?: string;
  og_image_url?: string;
}

const DEFAULT_OG_IMAGE = 'https://nkhb.org/images/nkhb-social-logo-20260825.png';

const SEO: React.FC<SEOProps> = ({ slug, fallback }) => {
  const { lang } = useI18n();
  const [data, setData] = useState<SEOData | null>(null);
  const [siteSettings, setSiteSettings] = useState<any>({});

  useEffect(() => {
    const fetchSEO = async () => {
      // Fetch SEO and Site Settings in parallel
      const [seoRes, siteRes] = await Promise.all([
        supabase.from('seo_settings').select('*').eq('page_slug', slug).maybeSingle(),
        supabase.from('sites_settings').select('*')
      ]);

      const { data: seoData, error: seoError } = seoRes;
      const { data: siteData } = siteRes;

      if (siteData) {
        const settingsMap = siteData.reduce((acc: any, curr) => {
          acc[curr.key] = curr;
          return acc;
        }, {});
        setSiteSettings(settingsMap);
      }

      if (!seoError && seoData) {
        setData(seoData);
      } else {
        const { data: pageData, error: pageError } = await supabase
          .from('pages')
          .select('title_ko, title_en, content_ko, content_en')
          .eq('slug', slug)
          .maybeSingle();

        if (!pageError && pageData) {
          setData({
            title_ko: `${pageData.title_ko} | 뉴코리아 희망방송`,
            title_en: `${pageData.title_en} | NKHB`,
            description_ko: pageData.content_ko?.substring(0, 160).replace(/<[^>]*>/g, '') || '',
            description_en: pageData.content_en?.substring(0, 160).replace(/<[^>]*>/g, '') || '',
          });
        } else if (fallback) {
          setData(fallback);
        }
      }
    };
    fetchSEO();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  if (!data) return null;

  const siteName = lang === 'ko' 
    ? (siteSettings.site_name?.value_ko || '뉴코리아 희망방송 (NKHB)')
    : (siteSettings.site_name?.value_en || 'New Korea Hope Broadcasting (NKHB)');

  const title = lang === 'ko' ? data.title_ko : data.title_en;
  const description = lang === 'ko' ? data.description_ko : data.description_en;
  const keywords = lang === 'ko' ? data.keywords_ko : data.keywords_en;
  
  // The homepage social preview must stay in sync with the current main logo.
  // Other pages can continue to use their page-specific/admin-configured image.
  const ogImage = slug === 'home'
    ? DEFAULT_OG_IMAGE
    : data.og_image_url || siteSettings.default_og_image?.value_ko || DEFAULT_OG_IMAGE;
  const siteUrl = 'https://nkhb.org';
  const currentUrl = `${siteUrl}${window.location.pathname === '/' ? '' : window.location.pathname}`;

  // Normalize the current pathname by stripping a leading `/en`
  // (`/en/about` -> `/about`, `/en` -> `/`).
  const rawPath = window.location.pathname;
  const strippedPath = rawPath.replace(/^\/en(?=\/|$)/, '');
  const normalizedPath = strippedPath === '' ? '/' : strippedPath;

  // Korean version (no prefix) and English version (`/en` prefix).
  const koUrl = `${siteUrl}${normalizedPath}`;
  const enUrl = `${siteUrl}${normalizedPath === '/' ? '/en' : `/en${normalizedPath}`}`;

  const googleVerification = siteSettings.google_site_verification?.value_ko;
  const naverVerification = siteSettings.naver_site_verification?.value_ko;

  const structuredData = {
    "@context": "https://schema.org",
    "@type": slug === 'home' ? "Organization" : "WebPage",
    "name": siteName,
    "url": siteUrl,
    "logo": ogImage,
    "description": description,
    "sameAs": [
        "https://nkfi.org"
    ]
  };

  return (
    <Helmet>
      <title>{title}</title>
      <meta name="description" content={description} />
      {keywords && <meta name="keywords" content={keywords} />}
      <link rel="canonical" href={currentUrl} />
      
      {/* Verification Tags */}
      {googleVerification && <meta name="google-site-verification" content={googleVerification} />}
      {naverVerification && <meta name="naver-site-verification" content={naverVerification} />}
      
      <link rel="alternate" href={koUrl} hrefLang="ko" />
      <link rel="alternate" href={enUrl} hrefLang="en" />
      <link rel="alternate" href={koUrl} hrefLang="x-default" />

      <meta property="og:type" content="website" />
      <meta property="og:site_name" content={siteName} />
      <meta property="og:title" content={title} />
      <meta property="og:description" content={description} />
      <meta property="og:image" content={ogImage} />
      {ogImage === DEFAULT_OG_IMAGE && <meta property="og:image:type" content="image/png" />}
      {ogImage === DEFAULT_OG_IMAGE && <meta property="og:image:width" content="1200" />}
      {ogImage === DEFAULT_OG_IMAGE && <meta property="og:image:height" content="630" />}
      <meta property="og:image:alt" content={`${siteName} 로고`} />
      <meta property="og:url" content={currentUrl} />
      <meta property="og:locale" content={lang === 'ko' ? 'ko_KR' : 'en_US'} />

      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={title} />
      <meta name="twitter:description" content={description} />
      <meta name="twitter:image" content={ogImage} />
      <meta name="twitter:image:alt" content={`${siteName} 로고`} />

      <script type="application/ld+json">
        {JSON.stringify(structuredData)}
      </script>
    </Helmet>
  );
};

export default SEO;
