import {View,Text,StyleSheet,ScrollView,Pressable,Linking,useColorScheme} from 'react-native';import {useQuery} from '@tanstack/react-query';import {dashboard,money} from '../src/shared/api';
const C={bg:'#FFF8F1',card:'#fff',text:'#23150C',muted:'#7A6A5E',brand:'#E86A17',green:'#1B8A4B',red:'#D64545',amber:'#B7791F'};
const D={...C,bg:'#17110D',card:'#241A13',text:'#FFF3E8',muted:'#C9B4A3'};
function useT(){return useColorScheme()==='dark'?D:C}

export default function Home(){const t=useT();const q=useQuery({queryKey:['dash'],queryFn:dashboard});
const d=q.data;return <ScrollView style={{backgroundColor:t.bg}} contentContainerStyle={s.p}>
<Text style={[s.h,{color:t.text}]}>فاتورتي</Text><Text style={{color:t.muted}}>فلوسك تحت عينك، والمتأخر ما يضيعش.</Text>
{q.isLoading?<Text style={{color:t.text}}>بنحمّل…</Text>:q.isError||!d?<Text style={{color:t.red}}>مش قادرين نوصل للسيرفر، جرّب تاني.</Text>:<>
<View style={s.row}>{[['دخل الشهر',d.monthIncome,t.green],['مستحق',d.due,t.amber],['متأخر',d.overdue,t.red]].map(([l,v,c]:any)=><View key={l} style={[s.card,{backgroundColor:t.card}]}><Text style={{color:t.muted}}>{l}</Text><Text style={[s.big,{color:c}]}>{money(v)}</Text></View>)}</View>
<Text style={[s.h2,{color:t.text}]}>أحدث الفواتير</Text>
{d.invoices.map((i:any)=><View key={i.id} style={[s.item,{backgroundColor:t.card}]}><View><Text style={{color:t.text,fontWeight:'700'}}>{i.client}</Text><Text style={{color:t.muted}}>{i.code} · استحقاق {i.due}</Text></View><Text style={{color:t.brand,fontWeight:'800'}}>{money(i.total)}</Text></View>)}
</>}</ScrollView>}
const s=StyleSheet.create({p:{padding:20,gap:14},h:{fontSize:32,fontWeight:'900'},h2:{fontSize:20,fontWeight:'800',marginTop:8},row:{flexDirection:'row-reverse',gap:10},card:{flex:1,borderRadius:18,padding:14,gap:6},big:{fontSize:17,fontWeight:'900'},item:{borderRadius:16,padding:16,flexDirection:'row-reverse',justifyContent:'space-between',alignItems:'center'}});
