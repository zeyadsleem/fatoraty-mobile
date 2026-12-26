import {View,Text,StyleSheet,ScrollView,Pressable,Linking,useColorScheme} from 'react-native';import {useQuery} from '@tanstack/react-query';import {dashboard,money} from '../src/shared/api';
const C={bg:'#FFF8F1',card:'#fff',text:'#23150C',muted:'#7A6A5E',brand:'#E86A17',green:'#1B8A4B',red:'#D64545',amber:'#B7791F'};
const D={...C,bg:'#17110D',card:'#241A13',text:'#FFF3E8',muted:'#C9B4A3'};
function useT(){return useColorScheme()==='dark'?D:C}

export default function Clients(){const t=useT();const q=useQuery({queryKey:['dash'],queryFn:dashboard});
return <ScrollView style={{backgroundColor:t.bg}} contentContainerStyle={s.p}><Text style={[s.h,{color:t.text}]}>العملاء</Text>
{q.data?.clients.map((c:any)=><View key={c.id} style={[s.item,{backgroundColor:t.card}]}><Text style={{color:t.text,fontWeight:'800'}}>{c.name}</Text><Text style={{color:t.muted}}>إجمالي التعامل {money(c.total)} · مستحق {money(c.outstanding)}</Text></View>)}
</ScrollView>}
const s=StyleSheet.create({p:{padding:20,gap:12},h:{fontSize:28,fontWeight:'900'},item:{borderRadius:16,padding:16,gap:4}});
