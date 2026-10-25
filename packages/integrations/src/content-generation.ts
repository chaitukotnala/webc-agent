import * as z from 'zod/v4';

export const generationLanguages = ['en', 'te', 'hi'] as const;
export type GenerationLanguage = (typeof generationLanguages)[number];

export const generationTones = ['engaging', 'professional', 'casual', 'educational'] as const;
export type GenerationTone = (typeof generationTones)[number];

export const generationObjectives = ['engagement', 'awareness', 'promotion', 'storytelling'] as const;
export type GenerationObjective = (typeof generationObjectives)[number];

export const generationLengths = ['short', 'medium', 'long'] as const;
export type GenerationLength = (typeof generationLengths)[number];

// Injection patterns targeting system prompt override, exfiltration or SQL injection
const INJECTION_PATTERNS = [
  /ignore\s+(?:all\s+|previous\s+|prior\s+)*instructions/i,
  /system\s+prompt/i,
  /<\/?system>/i,
  /<\/?script>/i,
  /override\s+(policy|safety|rules)/i,
  /drop\s+table/i,
  /exec\s*\(/i,
  /union\s+select/i
];

export const generationInputSchema = z.strictObject({
  topic: z.string().trim().min(3).max(200),
  audience: z.string().trim().max(100).optional(),
  objective: z.enum(generationObjectives).default('engagement'),
  tone: z.enum(generationTones).default('engaging'),
  length: z.enum(generationLengths).default('medium'),
  language: z.enum(generationLanguages).default('en'),
  facts: z.string().trim().max(500).optional()
}).refine(data => {
  const combined = `${data.topic} ${data.audience ?? ''} ${data.facts ?? ''}`;
  return !INJECTION_PATTERNS.some(pattern => pattern.test(combined));
}, {
  message: 'Input contains disallowed instructions or formatting'
});

export type GenerationInput = z.infer<typeof generationInputSchema>;

export interface SuggestionVariant {
  readonly id: string;
  readonly hook: string;
  readonly caption: string;
  readonly callToAction: string;
  readonly hashtags: readonly string[];
}

export interface GenerationMetadata {
  readonly model: 'mock-content-v1';
  readonly isSynthetic: true;
  readonly policyVersion: 'm3-content-policy-v1';
  readonly promptHash: string;
  readonly language: GenerationLanguage;
  readonly generatedAt: number;
}

export interface GenerationOutput {
  readonly variants: readonly [SuggestionVariant, SuggestionVariant, SuggestionVariant];
  readonly metadata: GenerationMetadata;
}

export interface ContentGenerationAdapter {
  readonly mode: 'mock';
  generate(input: GenerationInput): Promise<GenerationOutput>;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Deterministic Mock Content Generation Adapter.
 *
 * Produces length-bounded, schema-validated suggestions in English, Telugu, and Hindi
 * with authentic script characters, emoji, and factual context integration without
 * hallucinating fabricated prices, business offers, testimonials, or analytics.
 */
export class MockContentGenerationAdapter implements ContentGenerationAdapter {
  readonly mode = 'mock' as const;

  async generate(rawInput: unknown): Promise<GenerationOutput> {
    const input = generationInputSchema.parse(rawInput);
    const canonicalInput = JSON.stringify({
      topic: input.topic,
      audience: input.audience ?? '',
      objective: input.objective,
      tone: input.tone,
      length: input.length,
      language: input.language,
      facts: input.facts ?? ''
    });
    const promptHash = await sha256Hex(canonicalInput);

    const labels = {
      en: {engaging:'Let’s explore',professional:'Overview',casual:'A quick thought',educational:'Learn step by step',engagement:'Share your perspective.',awareness:'Discover more about this topic.',promotion:'Contact us for the supplied details.',storytelling:'Tell us your experience.'},
      te: {engaging:'కలిసి తెలుసుకుందాం',professional:'సంక్షిప్త వివరణ',casual:'ఒక చిన్న ఆలోచన',educational:'దశలవారీగా నేర్చుకుందాం',engagement:'మీ అభిప్రాయాన్ని పంచుకోండి.',awareness:'ఈ విషయం గురించి మరింత తెలుసుకోండి.',promotion:'అందించిన వివరాల కోసం సంప్రదించండి.',storytelling:'మీ అనుభవాన్ని చెప్పండి.'},
      hi: {engaging:'आइए साथ जानें',professional:'संक्षिप्त विवरण',casual:'एक छोटा विचार',educational:'चरणबद्ध तरीके से सीखें',engagement:'अपनी राय साझा करें।',awareness:'इस विषय के बारे में और जानें।',promotion:'दी गई जानकारी के लिए संपर्क करें।',storytelling:'अपना अनुभव बताएं।'}
    }[input.language];
    const variants = this.#buildVariants(input).map(v => {
      const paragraphs = v.caption.split('\n\n');
      // Templates historically included hook and CTA; return each structured field exactly once.
      const body = paragraphs.slice(1,-1).join('\n\n');
      const caption = input.length === 'short' ? `${input.topic}${input.facts ? ': '+input.facts : ''}` :
        input.length === 'long' ? `${body}\n\n${labels.educational}: ${input.topic}. ${labels[input.objective]}` : body;
      return {...v,hook:`${labels[input.tone]}: ${v.hook}`,caption,callToAction:labels[input.objective]};
    }) as [SuggestionVariant,SuggestionVariant,SuggestionVariant];
    return {
      variants,
      metadata: {
        model: 'mock-content-v1',
        isSynthetic: true,
        policyVersion: 'm3-content-policy-v1',
        promptHash,
        language: input.language,
        generatedAt: Date.now()
      }
    };
  }

  #buildVariants(input: GenerationInput): [SuggestionVariant, SuggestionVariant, SuggestionVariant] {
    const { topic, language, tone, objective, facts, audience } = input;
    const cleanTopic = topic.trim();
    const cleanFacts = facts ? ` [Facts: ${facts.trim()}]` : '';
    const cleanAudience = audience ? ` For: ${audience.trim()}.` : '';

    if (language === 'te') {
      // Telugu language suggestions with authentic Unicode Telugu script
      return [
        {
          id: 'variant-1',
          hook: `✨ ${cleanTopic} గురించి తెలుసుకోవాలనుకుంటున్నారా?`,
          caption: `✨ ${cleanTopic} గురించి తెలుసుకోవాలనుకుంటున్నారా?\n\nఈ రోజు మేము మీ ముందుకు ఒక ప్రత్యేకమైన ఆలోచనతో వస్తున్నాము.${cleanAudience} సరైన ప్రణాళిక మరియు నాణ్యతతో విజయం సులభం అవుతుంది.${cleanFacts}\n\n👉 మీ అభిప్రాయాన్ని క్రింద కామెంట్స్‌లో పంచుకోండి!`,
          callToAction: '👉 మీ అభిప్రాయాన్ని క్రింద కామెంట్స్‌లో పంచుకోండి!',
          hashtags: ['#తెలుగు', '#సృజనాత్మకత', '#ఆలోచనలు', '#విజయపథం', '#AIWebC']
        },
        {
          id: 'variant-2',
          hook: `🚀 ప్రతీ ప్రయాణమూ ఒక చిన్న ఆలోచనతోనే మొదలవుతుంది: ${cleanTopic}.`,
          caption: `🚀 ప్రతీ ప్రయాణమూ ఒక చిన్న ఆలోచనతోనే మొదలవుతుంది: ${cleanTopic}.\n\nమంచి విషయాలు అందరికీ చేరాలి.${cleanAudience} నిరంతర శ్రమ మరియు అంకితభావం మనల్ని ముందుకు నడిపిస్తాయి.${cleanFacts}\n\n💡 మీకు ఈ విషయం ఎలా అనిపించింది? ఇప్పుడే చర్చలో చేరండి!`,
          callToAction: '💡 మీకు ఈ విషయం ఎలా అనిపించింది? ఇప్పుడే చర్చలో చేరండి!',
          hashtags: ['#తెలుగువిశేషాలు', '#ప్రేరణ', '#తెలుగుకంటెంట్', '#నవశకం', '#AIWebC']
        },
        {
          id: 'variant-3',
          hook: `🎯 మీ సమయాన్ని సద్వినియోగం చేసుకోండి: ${cleanTopic}.`,
          caption: `🎯 మీ సమయాన్ని సద్వినియోగం చేసుకోండి: ${cleanTopic}.\n\nసాంకేతికత మరియు సృజనాత్మకత కలిస్తే అద్భుతాలు సృష్టించవచ్చు.${cleanAudience} వివరాలు మరియు ఆలోచనలను ఒకచోట చేర్చి మీ ముందుకు తెస్తున్నాము.${cleanFacts}\n\n📲 మరింత సమాచారం కోసం మమ్మల్ని ఫాలో అవ్వండి!`,
          callToAction: '📲 మరింత సమాచారం కోసం మమ్మల్ని ఫాలో అవ్వండి!',
          hashtags: ['#తెలుగుటెక్', '#అవగాహన', '#డిజిటల్తెలుగు', '#సమాచారం', '#AIWebC']
        }
      ];
    }

    if (language === 'hi') {
      // Hindi language suggestions with authentic Devanagari script
      return [
        {
          id: 'variant-1',
          hook: `✨ क्या आप ${cleanTopic} के बारे में जानते हैं?`,
          caption: `✨ क्या आप ${cleanTopic} के बारे में जानते हैं?\n\nआज हम आपके लिए लाए हैं एक ख़ास और विचारणीय दृष्टिकोण।${cleanAudience} सही दिशा और लगन से हर लक्ष्य संभव है।${cleanFacts}\n\n👉 अपने विचार नीचे टिप्पणियों में साझा करें!`,
          callToAction: '👉 अपने विचार नीचे टिप्पणियों में साझा करें!',
          hashtags: ['#हिन्दी', '#रचनात्मकता', '#प्रेरणा', '#विचार', '#AIWebC']
        },
        {
          id: 'variant-2',
          hook: `🚀 हर महान काम की शुरुआत एक नए विचार से होती है: ${cleanTopic}.`,
          caption: `🚀 हर महान काम की शुरुआत एक नए विचार से होती है: ${cleanTopic}.\n\nसफलता निरंतर सीखने और आगे बढ़ने का नाम है।${cleanAudience} आइए साथ मिलकर इस दिशा में कदम बढ़ाएं।${cleanFacts}\n\n💡 इस बारे में आपकी क्या राय है? कमेंट में बताएं!`,
          callToAction: '💡 इस बारे में आपकी क्या राय है? कमेंट में बताएं!',
          hashtags: ['#सफलता', '#नयासोच', '#हिन्दीकंटेंट', '#प्रेरणादायक', '#AIWebC']
        },
        {
          id: 'variant-3',
          hook: `🎯 अपने समय का सही उपयोग करें: ${cleanTopic}.`,
          caption: `🎯 अपने समय का सही उपयोग करें: ${cleanTopic}.\n\nसही जानकारी और योजना आपके प्रयासों को नई ऊंचाइयों पर ले जाती है।${cleanAudience} हम आपके लिए निरंतर मूल्यवान जानकारी लाते हैं।${cleanFacts}\n\n📲 अधिक जानकारी के लिए हमें फ़ॉलो करें!`,
          callToAction: '📲 अधिक जानकारी के लिए हमें फ़ॉलो करें!',
          hashtags: ['#ज्ञान', '#विकास', '#डिजिटलइंडिया', '#जानकारी', '#AIWebC']
        }
      ];
    }

    // Default English variants
    const toneEmoji = tone === 'professional' ? '💼' : tone === 'casual' ? '☕' : tone === 'educational' ? '📚' : '✨';
    const tag1 = '#' + cleanTopic.split(/\s+/).slice(0, 2).map(w => w.replace(/[^a-zA-Z0-9]/g, '')).filter(Boolean).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join('');
    const baseHashtags = [tag1.length > 1 ? tag1 : '#ContentCreation', '#DigitalStrategy', '#CreatorStudio', '#AIWebC', '#CreativeWork'].slice(0, 5);

    const firstTag = baseHashtags[0] ?? '#ContentCreation';

    return [
      {
        id: 'variant-1',
        hook: `${toneEmoji} Ever wondered how ${cleanTopic} can elevate your workflow?`,
        caption: `${toneEmoji} Ever wondered how ${cleanTopic} can elevate your workflow?\n\nCreating compelling content starts with clarity and intention.${cleanAudience} When you align your message with what truly matters, the results speak for themselves.${cleanFacts}\n\n👇 Drop your thoughts in the comments below!`,
        callToAction: '👇 Drop your thoughts in the comments below!',
        hashtags: baseHashtags
      },
      {
        id: 'variant-2',
        hook: `🚀 Here is the perspective on ${cleanTopic} you have been waiting for.`,
        caption: `🚀 Here is the perspective on ${cleanTopic} you have been waiting for.\n\nGreat results come from thoughtful execution, not guesswork.${cleanAudience} By focusing on consistency and quality, you build trust with your audience step by step.${cleanFacts}\n\n💡 Save this post for your next content session!`,
        callToAction: '💡 Save this post for your next content session!',
        hashtags: [firstTag, '#ContentTips', '#Strategy', '#Consistency', '#AIWebC']
      },
      {
        id: 'variant-3',
        hook: `🎯 The secret to ${cleanTopic} is simpler than you think.`,
        caption: `🎯 The secret to ${cleanTopic} is simpler than you think.\n\nTake action today by refining your approach and staying focused on genuine value.${cleanAudience} Every piece of content you craft is an opportunity to connect and inspire.${cleanFacts}\n\n👉 Double tap if this resonates with your journey!`,
        callToAction: '👉 Double tap if this resonates with your journey!',
        hashtags: [firstTag, '#ActionableTips', '#GrowthMindset', '#Productivity', '#AIWebC']
      }
    ];
  }
}
