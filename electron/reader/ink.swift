// Reads pen strokes as words with the text reader built into macOS. Nothing leaves the Mac.
// Panna starts this small program and talks to it in lines of JSON:
//   in:  {"id":1,"ink":[[x,y,x,y,…],…],"line":[strokes just before it],"one":true}   out: {"id":1,"text":["best guess","second guess"]}
// "one" means a single word: it is read twice, alone and with the words before it, and only a guess that both agree on,
// or that is a real word, is given back. No answer means: leave the handwriting as it is.
import AppKit
import Vision

struct Ask: Decodable { let id: Int; let ink: [[Double]]; let line: [[Double]]?; let one: Bool?; let told: String?; let skip: Int? }
struct Reply: Encodable { let id: Int; let text: [String] }

func picture(_ ink: [[Double]], _ size: Double, _ thick: Double) -> CGImage? {
  let xs = ink.flatMap { p in stride(from: 0, to: p.count - 1, by: 2).map { p[$0] } }, ys = ink.flatMap { p in stride(from: 1, to: p.count, by: 2).map { p[$0] } }
  guard let l = xs.min(), let r = xs.max(), let t = ys.min(), let b = ys.max() else { return nil }
  let k = min(size, 1600 / max(r - l, 1)), pad = 40.0, w = Int((r - l) * k + pad * 2), h = Int(max((b - t) * k, 60) + pad * 2)
  guard let c = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: 0) else { return nil }
  c.setFillColor(gray: 1, alpha: 1); c.fill(CGRect(x: 0, y: 0, width: w, height: h)); c.setStrokeColor(gray: 0, alpha: 1); c.setLineWidth(thick * k); c.setLineCap(.round); c.setLineJoin(.round)
  for p in ink where p.count > 1 {
    let at = { (i: Int) in CGPoint(x: (p[i] - l) * k + pad, y: Double(h) - ((p[i + 1] - t) * k + pad)) }
    c.move(to: at(0)); if p.count < 4 { c.addLine(to: at(0)) }
    for i in stride(from: 2, to: p.count - 1, by: 2) { c.addLine(to: at(i)) }
    c.strokePath()
  }
  return c.makeImage()
}

func seen(_ ink: [[Double]], _ size: Double = 4, _ thick: Double = 2.2) -> [String] {
  guard let img = picture(ink, size, thick) else { return [] }
  let r = VNRecognizeTextRequest(); r.recognitionLevel = .accurate; r.usesLanguageCorrection = true; r.recognitionLanguages = ["en-US"]; r.minimumTextHeight = 0
  do { try VNImageRequestHandler(cgImage: img).perform([r]) } catch { exit(3) } // Panna starts a fresh one for the next word
  // A line can come back in several parts. They are put together from left to right.
  let parts = (r.results ?? []).sorted { $0.boundingBox.minX < $1.boundingBox.minX }.map { $0.topCandidates(5).map(\.string) }.filter { !$0.isEmpty }
  guard parts.count > 1 else { return parts.first ?? [] }
  return (0..<(parts.map(\.count).max() ?? 0)).map { i in parts.map { i < $0.count ? $0[i] : $0[0] }.joined(separator: " ") }
}

let plain = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,:;!?'\"()-+=/&%@#*₹$’“”")
func known(_ w: String) -> Bool {
  let t = w.trimmingCharacters(in: .punctuationCharacters); if t.isEmpty || t.contains(" ") { return false }
  return NSSpellChecker.shared.checkSpelling(of: t, startingAt: 0, language: "en", wrap: false, inSpellDocumentWithTag: 0, wordCount: nil).location == NSNotFound
}
/// A word with a wide gap in it can look like two. If the halves are not words but the whole is, it was one.
func joined(_ t: String) -> String {
  var out: [String] = []
  for w in t.split(separator: " ").map(String.init) {
    if let l = out.last, l.count + w.count > 3, !(known(l) && known(w)), known(l + w), l.last?.isLetter == true, w.first?.isLowercase == true { out[out.count - 1] = l + w } else { out.append(w) }
  }
  return out.joined(separator: " ")
}
/// What is being written now. It is read with the words before it, which are then left out.
func run(_ q: Ask) -> [String] {
  var alone = seen(q.ink).map(joined); if alone.isEmpty { alone = seen(q.ink, 2, 3).map(joined) } // sometimes it sees nothing at one size
  guard let l = q.line, !l.isEmpty, let n = q.skip, n > 0 else { return alone }
  let rest = seen(l + q.ink).map { joined($0).split(separator: " ").map(String.init) }.filter { $0.count > n }.map { $0.dropFirst(n).joined(separator: " ") }
  return rest.first.map { $0.split(separator: " ").count == alone.first?.split(separator: " ").count } == true ? rest : alone
}
func word(_ q: Ask) -> [String] {
  var score: [String: Double] = [:], votes: [String: Int] = [:]
  func add(_ list: [String], _ weight: Double) {
    var had = Set<String>()
    for (i, t) in list.enumerated() where !t.isEmpty && t.unicodeScalars.allSatisfy({ plain.contains($0) || $0 == " " }) && had.insert(t).inserted { score[t, default: 0] += weight * (1 - Double(i) * 0.15); votes[t, default: 0] += 1 }
  }
  // Several looks, with thin and thick lines, small and large: a guess that keeps coming back is a safe one.
  for (size, thick) in [(4.0, 2.2), (2.0, 3.0), (3.0, 1.5)] {
    add(seen(q.ink, size, thick).map(joined), 1)
    if let l = q.line, !l.isEmpty { add(seen(l + q.ink, size, thick).map { joined($0).split(separator: " ").dropFirst(q.skip ?? 0).joined(separator: " ") }, 1) }
  }
  var looks = q.line?.isEmpty == false ? 6.0 : 3.0
  if let t = q.told, !t.isEmpty { add([t], 2.5); looks += 1 } // how it read as part of its line
  for w in score.keys where known(w) { score[w]! += looks * 0.3 }
  let best = score.sorted { $0.value > $1.value }
  guard let top = best.first, top.value >= looks * 0.7 else { return [] }
  return best.prefix(5).map(\.key)
}
setvbuf(stdout, nil, _IOLBF, 0)
while let line = readLine() {
  guard let q = try? JSONDecoder().decode(Ask.self, from: Data(line.utf8)) else { continue }
  let out = autoreleasepool { q.one == true ? word(q) : run(q) }
  if let d = try? JSONEncoder().encode(Reply(id: q.id, text: out)) { print(String(decoding: d, as: UTF8.self)) }
}
