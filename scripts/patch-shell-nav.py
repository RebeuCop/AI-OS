import sys

path = sys.argv[1]
with open(path, 'r', encoding='utf-8') as f:
    content = f.read()

OLD = "    {group:'sources',label:'Capsules pixel',description:'Vidéos verticales narrées, pour réviser',href:'/capsules-pixel',symbol:'▮',tone:'pink'},"
NEW = "    {group:'sources',label:'Studio doctoral',description:'Vidéos capsules et diaporamas HTML, pour réviser ou projeter',href:'/studio',symbol:'▮',tone:'pink'},"

if OLD not in content:
    print('NAV_ENTRY_NOT_FOUND'); sys.exit(1)
content = content.replace(OLD, NEW, 1)

with open(path, 'w', encoding='utf-8') as f:
    f.write(content)
print('PATCHED_OK')
