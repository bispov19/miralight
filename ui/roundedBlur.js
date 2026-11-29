// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// Background blur clipped to a rounded rectangle.
//
// Shell.BlurEffect only blurs rectangles, which would leave sharp blurred
// corners outside a rounded box. This effect builds the same kind of paint
// node chain (blit what is behind -> downscale -> Clutter.BlurNode) and then
// draws the result through a small fragment shader that cuts the corners.
//
// To stay cheap and free of feedback artifacts, the blurred background is
// captured only when the box appears, moves or changes size, and reused for
// every other frame.

import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GObject from 'gi://GObject';
import Mtk from 'gi://Mtk';

const MASK_DECLARATIONS = `
uniform vec2 ml_size;
uniform float ml_radius;
uniform float ml_opacity;
`;

const MASK_CODE = `
vec2 ml_p = cogl_tex_coord_in[0].xy * ml_size;
vec2 ml_h = ml_size * 0.5;
vec2 ml_q = abs(ml_p - ml_h) - (ml_h - vec2(ml_radius));
float ml_d = length(max(ml_q, 0.0)) + min(max(ml_q.x, ml_q.y), 0.0) - ml_radius;
cogl_color_out *= clamp(0.5 - ml_d, 0.0, 1.0) * ml_opacity;
`;

const MAX_SCALED_RADIUS = 12;
const MIN_DOWNSCALED_SIZE = 192;

function box(x2, y2) {
    return Clutter.ActorBox.new(0, 0, x2, y2);
}

export const RoundedBlurEffect = GObject.registerClass(
class MiralightRoundedBlurEffect extends Clutter.Effect {
    _init({radius = 36, cornerRadius = 20} = {}) {
        super._init();
        this._radius = radius;
        this._cornerRadius = cornerRadius;
        this._fboKey = null;
        this._cacheKey = null;
        this._cacheFb = null;
        this._failed = false;
    }

    set radius(r) {
        this._radius = r;
        this.invalidate();
    }

    set cornerRadius(r) {
        this._cornerRadius = r;
        this.queue_repaint();
    }

    /** Force a fresh capture of the background on the next frame. */
    invalidate() {
        this._cacheKey = null;
        this.queue_repaint();
    }

    vfunc_paint_node(node, paintContext, _flags) {
        const actor = this.get_actor();
        if (actor && !this._failed && this._radius > 0) {
            try {
                this._paintBlur(node, paintContext, actor);
            } catch (e) {
                // Never let a GPU/driver problem break the Shell: fall back
                // to the plain translucent background.
                this._failed = true;
                console.warn(`Miralight: background blur disabled: ${e.message}`);
            }
        }
        node.add_child(Clutter.ActorNode.new(actor, -1));
    }

    _findView(actor, fb) {
        for (const view of actor.peek_stage_views()) {
            if (view.get_framebuffer() === fb)
                return view;
        }
        return null;
    }

    _ensureBuffers(w, h, ds) {
        const key = `${w}x${h}/${ds}`;
        if (this._fboKey === key)
            return;
        this._fboKey = null;
        this._cacheKey = null;

        const ctx = global.stage.context.get_backend().get_cogl_context();
        const bw = Math.max(1, Math.ceil(w / ds));
        const bh = Math.max(1, Math.ceil(h / ds));

        // Full resolution copy of what is behind the actor.
        const bgTex = Cogl.Texture2D.new_with_size(ctx, w, h);
        const bgFb = Cogl.Offscreen.new_with_texture(bgTex);
        bgFb.allocate();
        bgFb.orthographic(0, 0, w, h, -1, 100);
        const bgPipe = Cogl.Pipeline.new(ctx);
        bgPipe.set_layer_texture(0, bgTex);
        bgPipe.set_layer_filters(0, Cogl.PipelineFilter.LINEAR, Cogl.PipelineFilter.LINEAR);
        bgPipe.set_layer_wrap_mode(0, Cogl.PipelineWrapMode.CLAMP_TO_EDGE);

        // Low resolution blurred result, kept between frames.
        const outTex = Cogl.Texture2D.new_with_size(ctx, bw, bh);
        const outFb = Cogl.Offscreen.new_with_texture(outTex);
        outFb.allocate();
        outFb.orthographic(0, 0, bw, bh, -1, 100);
        const maskPipe = Cogl.Pipeline.new(ctx);
        maskPipe.set_layer_texture(0, outTex);
        maskPipe.set_layer_filters(0, Cogl.PipelineFilter.LINEAR, Cogl.PipelineFilter.LINEAR);
        maskPipe.set_layer_wrap_mode(0, Cogl.PipelineWrapMode.CLAMP_TO_EDGE);
        maskPipe.add_snippet(Cogl.Snippet.new(Cogl.SnippetHook.FRAGMENT, MASK_DECLARATIONS, MASK_CODE));

        Object.assign(this, {_bgFb: bgFb, _bgPipe: bgPipe, _outFb: outFb, _maskPipe: maskPipe, _bw: bw, _bh: bh});
        this._uSize = maskPipe.get_uniform_location('ml_size');
        this._uRadius = maskPipe.get_uniform_location('ml_radius');
        this._uOpacity = maskPipe.get_uniform_location('ml_opacity');
        this._fboKey = key;
    }

    _paintBlur(node, paintContext, actor) {
        const fb = paintContext.get_framebuffer();
        const view = this._findView(actor, fb);
        const [aw, ah] = actor.get_size();
        if (aw < 2 || ah < 2)
            return;

        let recapture = false;
        let x = 0, y = 0, w, h;
        if (view) {
            const ext = actor.get_transformed_extents();
            const layout = new Mtk.Rectangle();
            view.get_layout(layout);
            const scale = view.get_scale();
            x = Math.round((ext.origin.x - layout.x) * scale);
            y = Math.round((ext.origin.y - layout.y) * scale);
            w = Math.round(ext.size.width * scale);
            h = Math.round(ext.size.height * scale);
            if (w < 2 || h < 2)
                return;
            let ds = 1;
            while (this._radius / ds > MAX_SCALED_RADIUS && w / ds > MIN_DOWNSCALED_SIZE && h / ds > MIN_DOWNSCALED_SIZE)
                ds *= 2;
            this._ensureBuffers(w, h, ds);
            const key = `${x},${y},${w},${h},${this._radius}`;
            recapture = key !== this._cacheKey || fb !== this._cacheFb;
            if (recapture) {
                this._cacheKey = key;
                this._cacheFb = fb;
                this._ds = ds;
            }
            this._physW = w;
            this._physH = h;
        } else if (!this._cacheKey) {
            // Painting off-stage (e.g. a screenshot) before any capture.
            return;
        }

        const pw = this._physW, ph = this._physH;
        const pipe = this._maskPipe;
        pipe.set_uniform_float(this._uSize, 2, 1, [pw, ph]);
        pipe.set_uniform_1f(this._uRadius, this._cornerRadius * (pw / aw));
        pipe.set_uniform_1f(this._uOpacity, actor.get_paint_opacity() / 255);

        if (!recapture) {
            const pn = Clutter.PipelineNode.new(pipe);
            pn.add_rectangle(box(aw, ah));
            node.add_child(pn);
            return;
        }

        const fbw = fb.get_width(), fbh = fb.get_height();
        const sx = Math.max(0, x), sy = Math.max(0, y);
        const ex = Math.min(fbw, x + w), ey = Math.min(fbh, y + h);
        if (ex <= sx || ey <= sy) {
            this._cacheKey = null;
            return;
        }

        const {_bw: bw, _bh: bh} = this;
        const outNode = Clutter.LayerNode.new_to_framebuffer(this._outFb, pipe);
        outNode.add_rectangle(box(aw, ah));
        node.add_child(outNode);

        const blurNode = Clutter.BlurNode.new(bw, bh, this._radius / this._ds);
        blurNode.add_rectangle(box(bw, bh));
        outNode.add_child(blurNode);

        const bgNode = Clutter.LayerNode.new_to_framebuffer(this._bgFb, this._bgPipe);
        bgNode.add_rectangle(box(bw, bh));
        blurNode.add_child(bgNode);

        const blit = Clutter.BlitNode.new(fb);
        blit.add_blit_rectangle(sx, sy, sx - x, sy - y, ex - sx, ey - sy);
        bgNode.add_child(blit);
    }

    vfunc_set_actor(actor) {
        super.vfunc_set_actor(actor);
        if (!actor) {
            this._fboKey = null;
            this._cacheKey = null;
            this._cacheFb = null;
            this._bgFb = this._bgPipe = this._outFb = this._maskPipe = null;
        }
    }
});
