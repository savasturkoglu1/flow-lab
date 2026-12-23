# Akış Laboratuvarı — Blood + WebAssembly performans projesi

Yoğun hesaplama gerektiren bir parçacık akış alanı simülatörü. Simülasyon çekirdeği Blood ile yazılıp `wasm32-unknown-unknown` hedefine **SIMD128** ile derleniyor; çizim WebGL2'de. Sayfa aynı algoritmanın saf JavaScript karşılığını da çalıştırıp canlı benchmark yapıyor.

## Ne var?

- 6 hareketli vorteksin oluşturduğu alan + fareyle eklenen 7. vorteks; parçacıklar sürtünmeli integrasyon, hız sınırı ve 1×1 torus sarması ile ilerliyor.
- **Blood motoru:** `blood/sim.blood`, SoA yerleşimi (`xs | ys | vxs | vys`), 4 parçacık/döngü `f32x4` SIMD (`f32x4.add/mul/div/sqrt`, `v128.load/store`, `v128.bitselect`). `sim.wasm` 10.8 KB, sıfır host import.
- **JS tabanı:** `web/sim.js`, aynı sabitler ve aynı işlem sırasıyla bire bir scalar taklit (init bit-birebir aynı, adım farkı ~1e-8).
- **WebGL2:** 4 float vertex attribute'u (SoA buffer'lardan) + hızla renklenen nokta sprite'ları + fade üçgeniyle iz (trail) efekti. JS yalnızca `bufferSubData` ve arayüzü yönetir.
- **Ölçüm:** canlı FPS, simülasyon ms, çizim ms; `Benchmark` 12 ısınma + 120 adım koşup iki motoru karşılaştırır (çizim hariç).
- Kontroller: motor seçimi, 25k–300k parçacık, duraklat (Boşluk), sıfırla, benchmark. `prefers`/mobil için duyarlı yerleşim.

## Yayın

Canlı site (GitHub Pages, `gh-pages` dalı `dist/` içeriğini kökte servis eder):

**https://savasturkoglu1.github.io/flow-lab/**

Kaynak depo: https://github.com/savasturkoglu1/flow-lab

Güncelleme: `sh build.sh` sonrası `dist/` içeriğini `gh-pages` dalına it; GitHub Pages birkaç dakikada yayına alır.

## Çalıştırma

```sh
cd flow-lab
python3 -m http.server 8766 --directory dist
# tarayıcıda: http://localhost:8766/
```

## Derleme ve doğrulama

```sh
sh flow-lab/build.sh        # blood/sim.blood -> dist/sim.wasm + web dosyaları
bun flow-lab/smoke.mjs      # ABI, sıfır import, init ve adım paritesi
```

Gerekenler: `blood` 0.0.20 (`~/.blood/bin`), Homebrew LLVM (`clang-23`, `wasm-ld`). `build.sh` `BLOOD_CC` ve `BLOOD_WASM_LD` değişkenlerini sırasıyla `/opt/homebrew/opt/llvm/bin/clang` ve `/opt/homebrew/bin/wasm-ld` olarak varsayılanlar.

## Ölçülen sonuçlar (headless Chrome, bu Mac, 23 Ara 2026)

Aynı başlangıç, 12 ısınma + 120 adım, ortalama simülasyon süresi (çizim hariç):

| Parçacık | Blood Wasm SIMD | JavaScript | Fark |
| ---: | ---: | ---: | ---: |
| 25.000 | 0.12 ms | 0.49 ms | 4.05× |
| 50.000 | 0.25 ms | 1.00 ms | 4.07× |
| 100.000 | 0.46 ms | 1.86 ms | 4.04× |
| 200.000 | 0.98 ms | 3.90 ms | 3.98× |
| 300.000 | 1.44 ms | 5.69 ms | 3.94× |

Canlı akışta 300k parçacıkta bile 60 FPS: Blood simülasyonu ~1.5 ms/kare, çizim ~0.2 ms/kare. (Wasm tek iş parçacıklı; hız SIMD + düşük bellek trafiğinden geliyor.)

## Dosyalar

```
flow-lab/
  blood/sim.blood      Blood Wasm çekirdeği (tek dosya)
  blood/package.blood  paket manifesti (caps: [], Ffi: sim_*)
  web/index.html       arayüz + stiller
  web/app.js           WebGL2, kontroller, istatistikler, benchmark
  web/sim.js           JS tabanı (aynı algoritma)
  build.sh             derleme + dist kopyalama
  smoke.mjs            tarayıcısız doğrulama
  dist/                index.html, app.js, sim.js, sim.wasm
```
