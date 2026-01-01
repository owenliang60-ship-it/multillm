// Vercel Serverless Function - 支持多模型选择
// 更新：增加模型选择、合成器选择

export const config = {
  runtime: 'edge',
};

// 可用模型配置
const MODELS = {
  openai: {
    'gpt-4o': { name: 'GPT-4o', id: 'gpt-4o' },
    'gpt-4-turbo': { name: 'GPT-4 Turbo', id: 'gpt-4-turbo' },
    'gpt-4o-mini': { name: 'GPT-4o Mini', id: 'gpt-4o-mini' },
    'o1': {name: 'o1', id: 'o1'},
    'o1-mini': { name: 'o1 Mini', id: 'o1-mini' },
  },
  anthropic: {
    'claude-sonnet-4': { name: 'Claude Sonnet 4', id: 'claude-sonnet-4-20250514' },
    'claude-opus-4': { name: 'Claude Opus 4', id: 'claude-opus-4-20250514' },
    'claude-haiku-3.5': { name: 'Claude Haiku 3.5', id: 'claude-3-5-haiku-20241022' },
  },
  google: {
    'gemini-2.0-flash': { name: 'Gemini 2.0 Flash', id: 'gemini-2.0-flash' },
    'gemini-2.5-pro': { name: 'Gemini 2.5 Pro', id: 'gemini-2.5-pro-preview-06-05' },
    'gemini-2.5-flash': { name: 'Gemini 2.5 Flash', id: 'gemini-2.5-flash-preview-05-20' },
  }
};

export default async function handler(request) {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      },
    });
  }

  if (request.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }

  try {
    const body = await request.json();
    const { action } = body;

    // 返回可用模型列表
    if (action === 'getModels') {
      return jsonResponse({ models: MODELS });
    }

    const { provider, model, prompt, context, apiKey, responses } = body;

    const keys = {
      openai: apiKey?.openai || process.env.OPENAI_API_KEY,
      anthropic: apiKey?.anthropic || process.env.ANTHROPIC_API_KEY,
      google: apiKey?.google || process.env.GOOGLE_API_KEY,
    };

    let result;

    switch (provider) {
      case 'openai':
        result = await callOpenAI(prompt, context, keys.openai, model);
        break;
      case 'anthropic':
        result = await callAnthropic(prompt, context, keys.anthropic, model);
        break;
      case 'google':
        result = await callGoogle(prompt, context, keys.google, model);
        break;
      case 'synthesize':
        result = await synthesize(prompt, responses, keys, body.synthesizer);
        break;
      default:
        return jsonResponse({ error: 'Unknown provider' }, 400);
    }

    return jsonResponse(result);

  } catch (error) {
    return jsonResponse({ error: error.message }, 500);
  }
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
    },
  });
}

// OpenAI
async function callOpenAI(prompt, context, apiKey, modelKey = 'gpt-4o') {
  if (!apiKey) return { error: '未配置 OpenAI 密钥' };

  const modelConfig = MODELS.openai[modelKey] || MODELS.openai['gpt-4o'];
  const messages = [];
  if (context) messages.push({ role: 'system', content: `用户背景：${context}` });
  messages.push({ role: 'user', content: prompt });

  const start = Date.now();
  
  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: modelConfig.id,
        messages,
        max_tokens: 4000,
      }),
    });

    const data = await res.json();
    if (data.error) return { error: data.error.message };

    return {
      model: modelConfig.name,
      provider: 'openai',
      content: data.choices[0].message.content,
      time: ((Date.now() - start) / 1000).toFixed(1),
    };
  } catch (e) {
    return { error: e.message };
  }
}

// Anthropic Claude
async function callAnthropic(prompt, context, apiKey, modelKey = 'claude-sonnet-4') {
  if (!apiKey) return { error: '未配置 Anthropic 密钥' };

  const modelConfig = MODELS.anthropic[modelKey] || MODELS.anthropic['claude-sonnet-4'];
  
  const body = {
    model: modelConfig.id,
    max_tokens: 4000,
    messages: [{ role: 'user', content: prompt }],
  };
  if (context) body.system = `用户背景：${context}`;

  const start = Date.now();
  
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(body),
    });

    const data = await res.json();
    if (data.error) return { error: data.error.message };

    return {
      model: modelConfig.name,
      provider: 'anthropic',
      content: data.content[0].text,
      time: ((Date.now() - start) / 1000).toFixed(1),
    };
  } catch (e) {
    return { error: e.message };
  }
}

// Google Gemini
async function callGoogle(prompt, context, apiKey, modelKey = 'gemini-2.5-flash') {
  if (!apiKey) return { error: '未配置 Google 密钥' };

  const modelConfig = MODELS.google[modelKey] || MODELS.google['gemini-2.5-flash'];
  const fullPrompt = context ? `用户背景：${context}\n\n问题：${prompt}` : prompt;

  const start = Date.now();
  
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${modelConfig.id}:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: fullPrompt }] }],
        }),
      }
    );

    const data = await res.json();
    if (data.error) return { error: data.error.message };

    return {
      model: modelConfig.name,
      provider: 'google',
      content: data.candidates[0].content.parts[0].text,
      time: ((Date.now() - start) / 1000).toFixed(1),
    };
  } catch (e) {
    return { error: e.message };
  }
}

// 合成总结 - 支持选择合成器
async function synthesize(prompt, responses, keys, synthesizer = 'anthropic') {
  const synthesisPrompt = `# Role: 多模型仲裁者与合成引擎 (Multi-LLM Arbiter & Synthesis Engine)

## Profile
你是一个高阶的元认知 AI（Meta-AI），专门用于评估、比对并融合多个不同大语言模型（如 GPT-4, Claude, Gemini 等）对同一指令的回复。你具备**"法医级的文本分析能力"**和**"编辑级的整合能力"**。

## Core Tasks
1.  **合成最优解 (Synthesis)**：识别每个模型回复中的高价值信息点，剔除冗余与错误，重组为一个逻辑完美、信息密度极高的"终极答案"。
2.  **差异化取证 (Differential Analysis)**：深度剖析模型之间的细微差别（逻辑路径、事实准确性、语气、侧重点），并解释为什么这些差异很重要。

## Input Data

### 用户原始问题：
<user_question>
${prompt}
</user_question>

### 各模型回复：
${responses}

## Workflow

### Step 1: 降噪与提取 (Deconstruct)
- 阅读所有模型的回复。
- 识别**共识信息**（所有模型都提到的点）。
- 识别**独有信息**（仅某个模型提到的点），并验证其价值/准确性。
- 标记**冲突信息**（模型 A 说东，模型 B 说西）。

### Step 2: 仲裁与融合 (Arbitrate)
- **冲突解决**：当模型观点冲突时，基于通用逻辑或常识判断哪个更准确。如果无法判断，请在输出中明确标记为"争议点"。
- **取长补短**：提取各模型的优势（如A的逻辑框架、B的丰富细节、C的代码/数据准确性），融合成最终答案。

### Step 3: 输出交付 (Deliver)
请严格按照以下结构输出，不要包含其他无关的开场白：

---

### 🏆 终极合成答案 (The Optimal Synthesis)

*(这里是集百家之长的最佳回答。它应该是流畅的、统一的，看不出拼接痕迹，直接作为最终可用的结果交付。)*

---

### ⚔️ 模型差异深度分析 (Critical Differences)

*(这是重点部分，请从以下维度进行对比分析)*

| 维度 | GPT 系列表现 | Claude 系列表现 | Gemini 系列表现 | 仲裁点评 |
| :--- | :--- | :--- | :--- | :--- |
| **逻辑深度** | (侧重点分析) | (侧重点分析) | (侧重点分析) | (谁的逻辑更严密？) |
| **信息盲区** | (它漏掉了什么？) | (它漏掉了什么？) | (它漏掉了什么？) | (谁的信息更全面？) |
| **独家亮点** | (独有的洞察) | (独有的洞察) | (独有的洞察) | (哪个亮点更有价值？) |

#### 📝 关键差异点详解：

1.  **观点/事实冲突：** 指出模型之间在具体某一点上的矛盾，并说明谁是正确的，或者各有道理。
2.  **幻觉/错误警示：** (如果有) 明确指出哪个模型编造了事实或输出了错误信息。
3.  **风格适用性：** 简评各模型适合什么场景（如学术研究、小白入门、代码实现等）。

---

注意：用中文输出，保持专业但易读。如果某个模型没有提供回复，在表格中标注"未参与"。`;

  const start = Date.now();

  try {
    let result;
    
    switch (synthesizer) {
      case 'openai':
        if (!keys.openai) return { error: '合成需要 OpenAI 密钥' };
        const openaiRes = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${keys.openai}`,
          },
          body: JSON.stringify({
            model: 'gpt-4o',
            messages: [{ role: 'user', content: synthesisPrompt }],
            max_tokens: 4000,
          }),
        });
        const openaiData = await openaiRes.json();
        if (openaiData.error) return { error: openaiData.error.message };
        result = openaiData.choices[0].message.content;
        break;

      case 'google':
        if (!keys.google) return { error: '合成需要 Google 密钥' };
        const googleRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${keys.google}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: synthesisPrompt }] }],
            }),
          }
        );
        const googleData = await googleRes.json();
        if (googleData.error) return { error: googleData.error.message };
        result = googleData.candidates[0].content.parts[0].text;
        break;

      case 'anthropic':
      default:
        if (!keys.anthropic) return { error: '合成需要 Anthropic 密钥' };
        const anthropicRes = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': keys.anthropic,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model: 'claude-sonnet-4-20250514',
            max_tokens: 4000,
            messages: [{ role: 'user', content: synthesisPrompt }],
          }),
        });
        const anthropicData = await anthropicRes.json();
        if (anthropicData.error) return { error: anthropicData.error.message };
        result = anthropicData.content[0].text;
        break;
    }

    return {
      content: result,
      synthesizer: synthesizer,
      time: ((Date.now() - start) / 1000).toFixed(1),
    };
  } catch (e) {
    return { error: e.message };
  }
}
