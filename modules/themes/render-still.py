#!/usr/bin/env python3
"""render-still.py <shader.glsl> <out.png> [w h] — renders a vesper wallpaper shader to a still PNG with WebGL in headless Chromium."""
import asyncio, base64, json, sys
from playwright.async_api import async_playwright
src, out = sys.argv[1], sys.argv[2]; W, H = (int(sys.argv[3]), int(sys.argv[4])) if len(sys.argv) > 4 else (2560, 1440)
decl, code = open(src).read().replace('// ---- DECLARATIONS ----', '').split('// ---- CODE ----')
decl = decl.replace('uniform float t;', '').replace('uniform float aspect;', '')
FS = f"""precision highp float; uniform float t; uniform float aspect; uniform vec2 res;
{decl}
void main() {{ vec4 cogl_tex_coord_in[1]; cogl_tex_coord_in[0] = vec4(gl_FragCoord.x / res.x, 1.0 - gl_FragCoord.y / res.y, 0.0, 1.0); vec4 cogl_color_out;
{code}
gl_FragColor = cogl_color_out; }}"""
HTML = """<canvas id=c width=%d height=%d></canvas><script>
const c=document.getElementById('c'),g=c.getContext('webgl',{preserveDrawingBuffer:true});
const sh=(t,s)=>{const o=g.createShader(t);g.shaderSource(o,s);g.compileShader(o);if(!g.getShaderParameter(o,g.COMPILE_STATUS))throw g.getShaderInfoLog(o);return o};
const p=g.createProgram();g.attachShader(p,sh(g.VERTEX_SHADER,'attribute vec2 a;void main(){gl_Position=vec4(a,0,1);}'));g.attachShader(p,sh(g.FRAGMENT_SHADER,%s));g.linkProgram(p);g.useProgram(p);
const b=g.createBuffer();g.bindBuffer(g.ARRAY_BUFFER,b);g.bufferData(g.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),g.STATIC_DRAW);
const l=g.getAttribLocation(p,'a');g.enableVertexAttribArray(l);g.vertexAttribPointer(l,2,g.FLOAT,false,0,0);
g.uniform1f(g.getUniformLocation(p,'t'),40.0);g.uniform1f(g.getUniformLocation(p,'aspect'),c.width/c.height);g.uniform2f(g.getUniformLocation(p,'res'),c.width,c.height);
g.drawArrays(g.TRIANGLE_STRIP,0,4);window.png=c.toDataURL('image/png');</script>""" % (W, H, json.dumps(FS))
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader']); pg = await b.new_page()
        err = []; pg.on('pageerror', lambda e: err.append(str(e)))
        await pg.set_content(HTML)
        try: await pg.wait_for_function('window.png', timeout=60000)
        except Exception: sys.exit('render error: ' + '; '.join(err))
        if err: sys.exit('\n'.join(err))
        open(out, 'wb').write(base64.b64decode((await pg.evaluate('window.png')).split(',')[1])); await b.close()
asyncio.run(main())
