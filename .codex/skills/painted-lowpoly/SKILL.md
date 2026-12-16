---
name: painted-lowpoly
description: Use when modeling, texturing or lighting low-poly 3D characters and props for the dig world (dev 짜퍼 game) from 2D game art (Spine atlas parts, relic icons). Target look is early-2000s BioWare RPGs (Neverwinter Nights, KOTOR) under a top-down camera: few polygons, hand-painted textures. Not flat-shaded or pixel-art low-poly.
---

Paint, don't model: merge Spine attachments into ~14 rigid ~100-tri parts, smooth-shaded, with shadows painted into the texture. No `flatShading`.

One 128–256 px atlas per model, cut from the source art (`.atlas` `bounds`; `rotate:90` swaps w/h) with 2 px padding; paint the tops and backs the 2D art never shows. Keep three's default Linear + mipmap filters, `SRGBColorSpace`, `MeshLambertMaterial` under one sun plus ambient, and `alphaTest` cutouts instead of blending.

Check every pass from the sprite's side view and from the game camera: the silhouette must match the sprite and every part must touch its parent.
