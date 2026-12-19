using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;

internal enum LinkState { Offline, Connecting, Online, Error }

internal static class MonitorIcon {
    static readonly Color[] Top={
        Color.FromArgb(195,195,195),Color.FromArgb(255,197,53),
        Color.FromArgb(110,201,75),Color.FromArgb(255,111,79)
    };
    static readonly Color[] Bottom={
        Color.FromArgb(83,83,83),Color.FromArgb(182,105,0),
        Color.FromArgb(12,112,0),Color.FromArgb(177,31,4)
    };
    static GraphicsPath Tile(float inset){
        var path=new GraphicsPath();
        float d=2.6f-inset,far=16-inset-d;
        path.AddArc(inset,inset,d,d,180,90);
        path.AddArc(far,inset,d,d,270,90);
        path.AddArc(far,far,d,d,0,90);
        path.AddArc(inset,far,d,d,90,90);
        path.CloseFigure();return path;
    }
    // Keep the stroke legible in the small notification-area bitmap.
    internal static Bitmap Draw(LinkState state,int size){
        var image=new Bitmap(size,size,PixelFormat.Format32bppArgb);
        int i=(int)state;
        var bounds=new RectangleF(0,0,16,16);
        using(var g=Graphics.FromImage(image))
        using(var outer=Tile(0))
        using(var inner=Tile(.65f))
        using(var fill=new LinearGradientBrush(bounds,Top[i],Bottom[i],78f))
        using(var rim=new LinearGradientBrush(bounds,Bottom[i],ControlDark(Bottom[i]),90f))
        using(var shine=new LinearGradientBrush(new RectangleF(0,0,16,5),Color.FromArgb(115,Color.White),Color.Transparent,90f))
        using(var line=new Pen(Color.White,size<=24?1.25f:.78f)){
            g.ScaleTransform(size/16f,size/16f);
            g.SmoothingMode=SmoothingMode.AntiAlias;
            g.PixelOffsetMode=PixelOffsetMode.Half;
            g.FillPath(rim,outer);g.FillPath(fill,inner);
            g.SetClip(new RectangleF(0,0,16,5));
            g.FillPath(shine,inner);g.ResetClip();
            line.LineJoin=LineJoin.Miter;
            float y=size==16?8.5f:8f;
            g.DrawLines(line,new[]{new PointF(1.8f,y),new PointF(5.1f,y),
                new PointF(6.8f,4.7f),new PointF(9.25f,11.2f),new PointF(10.9f,y),new PointF(14.2f,y)});
        }
        return image;
    }
    static Color ControlDark(Color c){return Color.FromArgb(c.R*2/3,c.G*2/3,c.B*2/3);}
    [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr handle);
    internal static Icon Create(LinkState state,int size){
        using(var image=Draw(state,size)){
            IntPtr handle=image.GetHicon();
            try{return (Icon)Icon.FromHandle(handle).Clone();}
            finally{DestroyIcon(handle);}
        }
    }
#if BUILD_ICON
    static void Main(string[] args){
        int[] sizes={16,24,32,48,64,128,256};
        using(var output=new BinaryWriter(File.Create(args[0]))){
            output.Write((ushort)0);output.Write((ushort)1);output.Write((ushort)sizes.Length);
            int offset=6+16*sizes.Length;
            foreach(int size in sizes){
                using(var bitmap=Draw(LinkState.Online,size))
                using(var stream=new MemoryStream()){
                    bitmap.Save(stream,ImageFormat.Png);
                    output.Write((byte)size);output.Write((byte)size);output.Write((ushort)0);
                    output.Write((ushort)1);output.Write((ushort)32);
                    output.Write((int)stream.Length);output.Write(offset);
                    long pos=output.BaseStream.Position;
                    output.BaseStream.Position=offset;output.Write(stream.ToArray());
                    offset+=(int)stream.Length;output.BaseStream.Position=pos;
                }
            }
        }
        if(args.Length>1)using(var sheet=new Bitmap(384,144)){
            using(var g=Graphics.FromImage(sheet)){
                g.Clear(Color.White);g.FillRectangle(Brushes.Black,0,96,384,48);
                for(int i=0;i<4;i++){
                    using(var large=Draw((LinkState)i,64))g.DrawImageUnscaled(large,i*96+16,8);
                    using(var small=Draw((LinkState)i,16)){
                        g.DrawImageUnscaled(small,i*96+40,76);g.DrawImageUnscaled(small,i*96+40,112);
                    }
                }
            }
            sheet.Save(args[1],ImageFormat.Png);
        }
    }
#endif
}
