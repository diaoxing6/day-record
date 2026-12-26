import Foundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

// All design dimensions use a 1024×1024 grid, with y increasing down.
let space = CGColorSpace(name: CGColorSpace.sRGB)!
func color(_ rgb: Int, _ opacity: CGFloat = 1) -> CGColor {
    CGColor(colorSpace: space, components: [CGFloat(rgb >> 16 & 255) / 255, CGFloat(rgb >> 8 & 255) / 255, CGFloat(rgb & 255) / 255, opacity])!
}
func pt(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x:x,y:y) }
func tile(_ inset: CGFloat = 0) -> CGPath {
    let path = CGMutablePath()
    let low: CGFloat = 100+inset
    let width: CGFloat = 1024-low*2
    let r: CGFloat = 185-inset
    func p(_ i: Int,_ u: CGFloat,_ v: CGFloat) -> CGPoint {
        let x=r*u, y=r*v
        switch i {
        case 0: return pt(low+width-x,low+y)
        case 1: return pt(low+width-y,low+width-x)
        case 2: return pt(low+x,low+width-y)
        default: return pt(low+y,low+x)
        }
    }
    path.move(to:p(0,1.53,0))
    for i in 0..<4 {
        path.addLine(to:p(i,1.53,0))
        path.addCurve(to:p(i,0.87,0.026),control1:p(i,1.19,0),control2:p(i,1.02,0.004))
        path.addCurve(to:p(i,0.32,0.32),control1:p(i,0.62,0.065),control2:p(i,0.46,0.18))
        path.addCurve(to:p(i,0.026,0.87),control1:p(i,0.18,0.46),control2:p(i,0.065,0.62))
        path.addCurve(to:p(i,0,1.53),control1:p(i,0.004,1.02),control2:p(i,0,1.19))
    }
    path.closeSubpath()
    return path
}
func disc(_ x: CGFloat,_ y: CGFloat,_ r: CGFloat) -> CGPath {
    CGPath(ellipseIn:CGRect(x:x-r,y:y-r,width:2*r,height:2*r), transform:nil)
}
func draw(_ size: Int) -> CGImage {
    let c=CGContext(data:nil,width:size,height:size,bitsPerComponent:8,bytesPerRow:0,space:space,bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue)!
    c.translateBy(x:0,y:CGFloat(size))
    let z=CGFloat(size)/1024
    c.scaleBy(x:z,y:-z)
    c.setShouldAntialias(true)
    let small=size<=32
    func fill(_ shape: CGPath,_ rgb:Int, _ opacity: CGFloat = 1) {
        c.addPath(shape)
        c.setFillColor(color(rgb,opacity))
        c.fillPath()
    }
    func shade(_ shape:CGPath,_ from:CGPoint,_ to:CGPoint,_ colors:[CGColor],_ locations:[CGFloat]?=nil) {
        let g=CGGradient(colorsSpace:space,colors:colors as CFArray,locations:locations)!
        c.saveGState()
        c.addPath(shape)
        c.clip()
        c.drawLinearGradient(g,start:from,end:to,options:[.drawsBeforeStartLocation,.drawsAfterEndLocation])
        c.restoreGState()
    }
    func glow(_ shape:CGPath,_ center:CGPoint,_ radius:CGFloat,_ rgb:Int,_ alpha:CGFloat) {
        c.saveGState()
        c.addPath(shape)
        c.clip()
        let g=CGGradient(colorsSpace:space, colors:[color(rgb,alpha),color(rgb,0)] as CFArray,locations:nil)!
        c.drawRadialGradient(g,startCenter:center,startRadius:0,endCenter:center,endRadius:radius,options:[])
        c.restoreGState()
    }
    func shadow(_ shape: CGPath,_ dy:CGFloat,_ blur:CGFloat,_ rgb:Int,_ alpha:CGFloat) {
        c.saveGState()
        c.setShadow(offset:CGSize(width:0,height:-dy*z),blur:blur*z,color:color(rgb,alpha))
        fill(shape,rgb)
        c.restoreGState()
    }
    func stroke(_ shape:CGPath,_ width:CGFloat,_ rgb:Int,_ alpha:CGFloat=1) {
        c.addPath(shape)
        c.setLineWidth(width)
        c.setStrokeColor(color(rgb,alpha))
        c.strokePath()
    }
    let outer=tile()
    if !small {
        shadow(outer,15,23,0x022821,0.24)
        shadow(outer,5,7,0x022821,0.1)
    }
    shade(outer,pt(500,100),pt(500,924),[color(0x30B5A4),color(0x188C80),color(0x054F4E),color(0x073B3D)])
    let inner=tile(7)
    shade(inner,pt(400,104),pt(610,920),[color(0x239D8C),color(0x14776F),color(0x07504F)])
    glow(inner,pt(256,72),600,0x74F4DA,0.25)
    glow(inner,pt(705,912),386,0x10DBBF,0.16)
    if !small {
        shade(outer,pt(512,100),pt(512,924),[color(0xC9FFF3,0.38),color(0xAAFFEA,0),color(0xAAFFEA,0),color(0x011B1C,0.16)],[0,0.032,0.958,1])
        stroke(tile(5),3,0xCDFFED,0.23)
    }
    let face=CGMutablePath()
    let x: CGFloat = 500, y: CGFloat = 524
    let gap: CGFloat = small ? 50:32
    let radius: CGFloat = small ? 280:269
    let k: CGFloat = 0.55228475
    let r: CGFloat = 16
    face.move(to:pt(x+radius-r,y))
    face.addQuadCurve(to:pt(x+radius,y+r),control:pt(x+radius,y))
    face.addCurve(to:pt(x,y+radius),control1:pt(x+radius-9,y+radius*k+6),control2:pt(x+radius*k-7,y+radius))
    face.addCurve(to:pt(x-radius,y),control1:pt(x-radius*k,y+radius),control2:pt(x-radius,y+radius*k))
    face.addCurve(to:pt(x-r,y-radius),control1:pt(x-radius,y-radius*k+7),control2:pt(x-radius*k-6,y-radius+9))
    face.addQuadCurve(to:pt(x,y-radius+r),control:pt(x,y-radius))
    face.addLine(to:pt(x,y-15))
    face.addQuadCurve(to:pt(x+15,y),control:pt(x,y))
    face.closeSubpath()
    let slice=CGMutablePath()
    let u=x+gap,v=y-gap
    slice.move(to:pt(u,v-radius+r))
    slice.addQuadCurve(to:pt(u+r,v-radius),control:pt(u,v-radius))
    slice.addCurve(to:pt(u+radius,v-r),control1:pt(u+radius*k+2,v-radius+9),control2:pt(u+radius-9,v-radius*k-2))
    slice.addQuadCurve(to:pt(u+radius-r,v),control:pt(u+radius,v))
    slice.addLine(to:pt(u+15,v))
    slice.addQuadCurve(to:pt(u,v-15),control:pt(u,v))
    slice.closeSubpath()
    for (shape,edge,front) in [(face,0xB0D8CF,[0xFFFFFF,0xF8FFFD,0xDFF4EE]),(slice,0xCF7B12,[0xFFF0A1,0xFFD064,0xFFAD25])] {
        if !small {
            shadow(shape,19,26,0x002E2B,0.43)
            shadow(shape,6,6,0x00221D,0.3)
            c.saveGState()
            c.translateBy(x:0,y:8)
            fill(shape,edge)
            c.restoreGState()
        }
        let b=shape.boundingBoxOfPath
        shade(shape,pt(b.midX-40,b.minY),pt(b.midX+40,b.maxY),front.map{color($0)})
        if !small {
            c.saveGState()
            c.addPath(shape)
            c.clip()
            stroke(shape,7,0xFFFFFF,0.52)
            c.restoreGState()
        }
    }
    if size>=48 {
        c.setLineCap(.round)
        for i in 0..<12 where i != 0 && i != 3 {
            let major=i%3==0
            let a=CGFloat(i)*CGFloat.pi/6
            let center=i<3 ? pt(u,v):pt(x,y)
            let p1:CGFloat=major ? 193:209
            let p2:CGFloat=228
            c.setStrokeColor(color(i<3 ? 0xA15B00:0x0A6159,major ? 0.87:0.42))
            c.setLineWidth(major ? 15:10)
            c.move(to:pt(center.x+p1*sin(a),center.y-p1*cos(a)))
            c.addLine(to:pt(center.x+p2*sin(a),center.y-p2*cos(a)))
            c.strokePath()
        }
    }
    return c.makeImage()!
}
func exportPNG(_ image: CGImage, _ name: String) {
    let url=URL(fileURLWithPath:name)
    let out=CGImageDestinationCreateWithURL(url as CFURL,UTType.png.identifier as CFString,1,nil)!
    CGImageDestinationAddImage(out,image,nil)
    precondition(CGImageDestinationFinalize(out))
}
for scale in [1,2] {
    for size in [16,32,128,256,512] {
        let image=draw(size*scale)
        exportPNG(image,"Journal.iconset/icon_\(size)x\(size)\(scale==2 ? "@2x":"").png")
    }
}
exportPNG(draw(256),"preview.png")

// Build a self-contained ICNS container. The modern ICNS tags map to scale-specific PNGs.
func bigEndianLength(_ n:Int)->Data {
    var v=UInt32(n).bigEndian
    return withUnsafeBytes(of:&v){Data($0)}
}
func chunk(_ tag:String,_ payload:Data) -> Data {
    precondition(tag.utf8.count==4)
    return Data(tag.utf8)+bigEndianLength(8+payload.count)+payload
}
let representations: [(String,Int,Int)] = [
    ("icp4",16,1),("icp5",32,1),("ic07",128,1),("ic08",256,1),("ic09",512,1),
    ("ic11",16,2),("ic12",32,2),("ic13",128,2),("ic14",256,2),("ic10",512,2)
]
var table=Data(), records=Data()
for (tag,size,scale) in representations {
    let url=URL(fileURLWithPath:"Journal.iconset/icon_\(size)x\(size)\(scale==2 ? "@2x":"").png")
    let block=chunk(tag,try Data(contentsOf:url))
    table.append(block.prefix(8))
    records.append(block)
}
let icnsURL=URL(fileURLWithPath:"Journal.icns")
try chunk("icns",chunk("TOC ",table)+records).write(to:icnsURL,options:.atomic)
let decoded=CGImageSourceCreateWithURL(icnsURL as CFURL,nil)!
let actual = (0..<CGImageSourceGetCount(decoded)).map { i in
    let img=CGImageSourceCreateImageAtIndex(decoded,i,nil)!
    precondition(img.width == img.height)
    return img.width
}.sorted()
print("Decoded ICNS representations:",actual)
precondition(actual==representations.map{$0.1*$0.2}.sorted())
