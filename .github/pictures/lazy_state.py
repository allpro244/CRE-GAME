import struct,sys
b=open(sys.argv[1],"rb").read(64); v=struct.unpack("<8Q",b)
print(*v[:5])
