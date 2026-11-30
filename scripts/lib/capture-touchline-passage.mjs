import { writeFile } from "node:fs/promises";

/** Record the displayed pitch and identify clips applied while its playhead advances. */
export async function captureTouchlinePassage(pitch, canvas, destination) {
  const timeline = pitch.getByRole("slider", { name: "Passage frame" });
  await timeline.focus();
  await timeline.press("End");
  const footage = canvas.evaluate(node => {
    const slider = node.closest("[data-testid='observation-pitch']").querySelector("input[type='range']");
    const stream = node.captureStream(30);
    const recorder = new MediaRecorder(stream, { mimeType: "video/webm;codecs=vp9", videoBitsPerSecond: 3200000 });
    return new Promise((resolve, reject) => {
      const chunks = [];
      const samples = new Set();
      const sidelineActions = new Set();
      let visibleSidelineSamples = 0;
      let maxVisibleSidelineActors = 0;
      let advancingSamples = 0;
      let previous = Number(slider.value);
      let request;
      function readFrame() {
        const playhead = Number(slider.value);
        if (playhead > previous) {
          advancingSamples++;
          for (const clip of (node.dataset.motionClips ?? "").split(/\s+/)) {
            if (clip) samples.add(clip);
          }
          const visible = Number(node.dataset.sidelineCount);
          if (visible > 0) {
            visibleSidelineSamples++;
            maxVisibleSidelineActors = Math.max(maxVisibleSidelineActors, visible);
            for (const action of (node.dataset.sidelineActions ?? "").split(/\s+/)) {
              if (action) sidelineActions.add(action);
            }
          }
        }
        previous = playhead;
        request = requestAnimationFrame(readFrame);
      }
      recorder.addEventListener("dataavailable", event => chunks.push(event.data));
      recorder.addEventListener("error", event => reject(event.error));
      recorder.addEventListener("stop", () => {
        cancelAnimationFrame(request);
        stream.getTracks().forEach(track => track.stop());
        const reader = new FileReader();
        reader.onerror = () => reject(reader.error);
        reader.onload = () => resolve({
          video: reader.result.split(",")[1],
          sampledClips: [...samples].sort(),
          advancingSamples,
          sidelineActions: [...sidelineActions].sort(),
          visibleSidelineSamples,
          maxVisibleSidelineActors,
        });
        reader.readAsDataURL(new Blob(chunks, { type: "video/webm" }));
      });
      request = requestAnimationFrame(readFrame);
      recorder.start(500);
      setTimeout(() => recorder.stop(), 8350);
    });
  });
  await pitch.getByRole("button", { name: "Replay passage", exact: true }).click();
  const { video, ...measurement } = await footage;
  const bytes = Buffer.from(video, "base64");
  await writeFile(destination, bytes);
  await timeline.focus();
  await timeline.press("Home");
  return { ...measurement, bytes: bytes.length };
}
