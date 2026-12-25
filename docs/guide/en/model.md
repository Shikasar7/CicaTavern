# Connect a model

CicaTavern doesn't come with a model. You connect one through your own model API. This chapter takes you from having no account to sending your first message.

## Do this first

1. Open **Settings → Model → Model providers** and click “Add”.
2. Pick a provider under “Start from a template”. The address and network are filled in for you, so only the API key is missing.
3. If you don't have a key yet, click “Create an API key ↗” under the API key field. Create one on the provider's site, copy it, and paste it here.
4. Click “Fetch model list”. When you see “Connected: … found”, click the models you want in the list below. This step costs nothing.
5. Click “Add”, then choose a model in **Settings → Model → Default model**.

![A provider's settings: paste the API key, then fetch the model list](../img/provider-form.webp)

If you have a ChatGPT plan and play on a computer, you don't need a key: see "Sign in with your ChatGPT plan" below.

Once you're connected, go on to [Start your first story](first-story.md).

## Which provider to choose

| Your situation | Options |
| --- | --- |
| You are in mainland China and don't want to set up a proxy | DeepSeek, Kimi, Zhipu, Qwen, SiliconFlow or Volcengine Ark. Their templates connect directly by default |
| You want to try many models with one key | OpenRouter. From mainland China it usually needs a proxy |
| You want Claude | Anthropic, or the “OpenRouter · Claude” template for OpenRouter. Both support cache breakpoints |
| You have a ChatGPT plan and play on a computer | “ChatGPT plan”. Sign in and use it, no key needed |
| The model runs on your own computer | Local Ollama, no key needed. For LM Studio, use the same template and change the port to 1234 |
| You use a relay service | Choose “Custom”, then fill in the address and API type from the relay's instructions |

Claude Pro and Claude Max subscriptions don't include API usage, so you can't use them in place of a key.

## Sign in with your ChatGPT plan

1. On your computer, open **Settings → Model → Model providers** and click “ChatGPT plan” on the left.
2. Click “Continue with ChatGPT”. Your browser opens. Sign in there and agree to let CicaTavern use your plan.
3. When you come back and see “Signed in”, choose a model under “ChatGPT plan” in **Settings → Model → Default model**.

This uses your own plan. Click “Manage usage ↗” to see how much you've used. Small automatic jobs, phone access and plugins don't use it by default; you can turn each of them on here. It can't draw pictures, and you can't set the temperature or output length. OpenAI's usage policies still apply. [Details, in Chinese](../reference/model.md#provider-chatgpt-plan)

> **Phone:** You can't sign in from the Android, iPhone or iPad app.

## Can't reach a provider from mainland China

Open **Settings → Connection → Network proxy**:

- If "System proxy" is on in your proxy app, choose “Use system proxy”.
- If it isn't, choose “Custom proxy address” and enter your proxy app's HTTP port, for example `http://127.0.0.1:7890`. A SOCKS port won't work.

The line below, “Now using …” or “Not using a proxy now”, shows how requests actually go out.

> **Android:** The app doesn't have this setting. Use the VPN mode of your proxy app instead.

## Should you turn thinking on?

“Thinking” is off by default, which gives the fastest replies. This setting only covers Claude models on the Anthropic API. Models such as DeepSeek, GLM and Qwen think first by default. To stop that, open “Advanced” in the provider's settings and set “Thinking” to “Close” (this means off).

Thinking counts as output too. If replies keep getting cut off halfway, raise “Max output tokens” under “Advanced”.

## Common problems

- **It says the API key is invalid or lacks permission**: copy the key again, paste it, and click “Fetch model list” once more. [Details, in Chinese](../reference/errors.md#err-provider-key-rejected)
- **It says 404**: the address or the model ID is wrong. The easiest fix is to add the provider again from a template and pick models from the list instead of typing them. [Details](../reference/errors.md#err-provider-404)
- **The models are listed, but sending a message fails**: the list only proves that the address and key are right, not that every model works. Switch to another model and send a message to test it.
- **You want a different model for this chat only**: use the model menu in the bar at the top of the chat. Other chats aren't affected. The first turn after a switch has to write the cache again, so it is a little slower and costs a little more.

Your key is stored as plain text in the data folder on your own device. Don't send that folder to anyone, and cover the key when you take screenshots.

<!-- nav -->

---

[Features of this chapter (in Chinese)](../reference/model.md)

[← Install and first launch](install.md) · [Contents](../../guide.en.md) · [Start your first story →](first-story.md)
