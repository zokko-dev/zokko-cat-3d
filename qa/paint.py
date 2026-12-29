"""確認用の塗り分け（Workbench の頂点色）：眼は白目・虹彩・瞳孔、体は口の中・まぶたの縁・鼻。pose_sheet.py と clip_video.py が使う。"""
import bpy,numpy as np
def paint():
    T={0:(.42,.36,.28,1),1:(.80,.50,.10,1),2:(.01,.01,.01,1)}                 # 眼は面の部位（白目・虹彩・瞳孔）、体は zone（口の中・まぶたの縁）で塗り分ける
    for x in bpy.data.objects:
        if x.type!='MESH': continue
        m=x.data; n=len(m.loops); C=np.tile(np.array(x.color,'f'),(n,1))
        if x.name.startswith('eye.') and 'part' in m.attributes:
            P=np.array([d.value for d in m.attributes['part'].data]); lt=np.empty(len(m.polygons),int); m.polygons.foreach_get('loop_total',lt); C=np.array([T[k] for k in np.repeat(P,lt)],'f')
        if x.name=='body':
            z=np.array([d.value for d in m.attributes['zone'].data]); vi=np.empty(n,int); m.loops.foreach_get('vertex_index',vi); z=z[vi]; C[(z==1)|(z==2)]=(.50,.24,.23,1); C[z==3]=(.10,.075,.06,1)
            if 'nose_mask' in m.attributes: w=np.array([d.value for d in m.attributes['nose_mask'].data])[vi][:,None]; C=C*(1-w)+np.array([.55,.30,.27,1],'f')*w
        ca=m.color_attributes.get('c_') or m.color_attributes.new('c_','FLOAT_COLOR','CORNER'); ca.data.foreach_set('color',C.astype('f').ravel()); i_=m.color_attributes.find('c_'); m.color_attributes.active_color_index=i_; m.color_attributes.render_color_index=i_
