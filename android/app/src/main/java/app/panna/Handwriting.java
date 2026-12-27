package app.panna;

import android.content.Context;
import android.content.SharedPreferences;
import com.google.mlkit.common.MlKitException;
import com.google.mlkit.common.model.DownloadConditions;
import com.google.mlkit.common.model.RemoteModelManager;
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognition;
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognitionModel;
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognitionModelIdentifier;
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognizer;
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognizerOptions;
import com.google.mlkit.vision.digitalink.recognition.Ink;
import com.google.mlkit.vision.digitalink.recognition.RecognitionContext;
import com.google.mlkit.vision.digitalink.recognition.WritingArea;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Reads pen strokes as words with Google's handwriting reader.
 * It works on the device: the strokes and the words are never sent anywhere. Its word list for English
 * is downloaded once, when the person turns the feature on.
 */
final class Handwriting {
  /** Gets the answer. Text is null when something went wrong. */
  interface Answer { void give(String text); }

  /** Set once the person has turned this on. Until then Google's code is not used at all. */
  private static final String ON = "handwriting";
  private final Context context;
  private DigitalInkRecognitionModel model;
  private DigitalInkRecognizer reader;

  Handwriting(Context c) { context = c; }

  private SharedPreferences saved() { return context.getSharedPreferences("panna", Context.MODE_PRIVATE); }

  private DigitalInkRecognitionModel model() {
    if (model != null) return model;
    DigitalInkRecognitionModelIdentifier id = null;
    try {
      id = DigitalInkRecognitionModelIdentifier.fromLanguageTag("en-IN");
      if (id == null) id = DigitalInkRecognitionModelIdentifier.fromLanguageTag("en-US");
    } catch (MlKitException ignored) { }
    model = id == null ? null : DigitalInkRecognitionModel.builder(id).build();
    return model;
  }

  /** Answers "ready" or "missing", or null when this device cannot do it. */
  void state(Answer a) {
    if (!saved().getBoolean(ON, false)) { a.give("missing"); return; }
    if (model() == null) { a.give(null); return; }
    RemoteModelManager.getInstance().isModelDownloaded(model)
        .addOnSuccessListener(on -> a.give(on ? "ready" : "missing"))
        .addOnFailureListener(e -> a.give(null));
  }

  /** Downloads the word list. Answers "ready", or null when it could not be downloaded. */
  void get(Answer a) {
    if (model() == null) { a.give(null); return; }
    RemoteModelManager.getInstance().download(model, new DownloadConditions.Builder().build())
        .addOnSuccessListener(v -> { saved().edit().putBoolean(ON, true).apply(); a.give("ready"); })
        .addOnFailureListener(e -> a.give(null));
  }

  /** Input: {"pre": words before, "w": width, "h": height of a line, "ink": [[x, y, x, y, …], …]}. Answers a list of guesses, best first. */
  void read(String json, Answer a) {
    if (!saved().getBoolean(ON, false) || model() == null) { a.give(null); return; }
    try {
      JSONObject in = new JSONObject(json);
      JSONArray ink = in.getJSONArray("ink");
      Ink.Builder b = Ink.builder();
      for (int i = 0; i < ink.length(); i++) {
        JSONArray p = ink.getJSONArray(i);
        Ink.Stroke.Builder s = Ink.Stroke.builder();
        for (int j = 0; j + 1 < p.length(); j += 2) s.addPoint(Ink.Point.create((float) p.getDouble(j), (float) p.getDouble(j + 1)));
        b.addStroke(s.build());
      }
      RecognitionContext c = RecognitionContext.builder()
          .setPreContext(in.optString("pre"))
          .setWritingArea(new WritingArea((float) in.getDouble("w"), (float) in.getDouble("h")))
          .build();
      if (reader == null) reader = DigitalInkRecognition.getClient(DigitalInkRecognizerOptions.builder(model).build());
      reader.recognize(b.build(), c)
          .addOnSuccessListener(r -> {
            JSONArray out = new JSONArray();
            for (var k : r.getCandidates()) if (out.length() < 6) out.put(k.getText());
            a.give(out.toString());
          })
          .addOnFailureListener(e -> a.give(null));
    } catch (JSONException | RuntimeException e) { a.give(null); }
  }

  void close() { if (reader != null) { reader.close(); reader = null; } }
}
