# Natalie conversation-motion research consent

**Consent scope:** natalie-conversation-motion-research  
**Policy version:** 2026-12-22  
**Default:** disabled

This is a separate, explicit processing purpose. A guardian must complete the
existing verified-consent challenge and record this exact scope and policy
version before the research endpoint accepts audio. A learner account cannot
grant this permission.

## What happens

- A guardian-authorized audio clip is sent to Moyo's configured internal
  conversation-motion gateway.
- The gateway forwards it to the self-hosted StreamTalk research worker and
  the GNM Body v4 retarget worker.
- StreamTalk produces body/hand motion from audio; the retarget service maps
  that motion to Natalie's GNM Body v4 skeleton.
- The service does not use the submitted audio to train or fine-tune a model.
- The application route and gateway do not persist the audio. StreamTalk uses
  a request-scoped temporary directory and removes it after inference.
- The generated motion response is returned with model/checkpoint provenance.
  The client must not play it until the GNM safety-axis calibration is approved.

## Operator responsibilities

The deployment operator must keep the worker hosts private, disable request
body logging, configure temporary storage, secure the gateway token, and
review cloud-provider retention/backup behavior. A no-store HTTP response does
not by itself prove that infrastructure logs or backups retain nothing.

This provider stack is research-only because the official StreamTalk inference
path requires SMPL-X model assets under noncommercial scientific research
terms. This consent does not grant a commercial license and does not replace
any third-party dataset, model, or checkpoint terms.

The current implementation is an opt-in research pathway, not an enabled
production feature. Do not enable it for real learner audio until the guardian
consent flow, deployment privacy controls, and research-only use case have
been reviewed and approved by the operator.
