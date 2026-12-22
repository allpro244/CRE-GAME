//! The random numbers the designs were modelled with (Python's random.Random: a Mersenne Twister), so a building drawn
//! here has its shutters, plants and sign colours where the Blender model has them.
pub struct Rand { mt: [u32; 624], i: usize }

impl Rand {
    /// random.Random(seed) for a whole number.
    pub fn new(seed: i64) -> Rand {
        let s = seed.unsigned_abs();
        let key: Vec<u32> = if s >> 32 == 0 { vec![s as u32] } else { vec![s as u32, (s >> 32) as u32] };
        let mut mt = [0u32; 624];
        mt[0] = 19650218;
        for i in 1..624 { mt[i] = 1812433253u32.wrapping_mul(mt[i - 1] ^ (mt[i - 1] >> 30)).wrapping_add(i as u32) }
        let (mut i, mut j) = (1, 0);
        for _ in 0..624.max(key.len()) {
            mt[i] = (mt[i] ^ (mt[i - 1] ^ (mt[i - 1] >> 30)).wrapping_mul(1664525)).wrapping_add(key[j]).wrapping_add(j as u32);
            i += 1; j += 1;
            if i >= 624 { mt[0] = mt[623]; i = 1 }
            if j >= key.len() { j = 0 }
        }
        for _ in 0..623 {
            mt[i] = (mt[i] ^ (mt[i - 1] ^ (mt[i - 1] >> 30)).wrapping_mul(1566083941)).wrapping_sub(i as u32);
            i += 1;
            if i >= 624 { mt[0] = mt[623]; i = 1 }
        }
        mt[0] = 0x8000_0000;
        Rand { mt, i: 624 }
    }
    fn word(&mut self) -> u32 {
        if self.i >= 624 {
            for k in 0..624 {
                let y = (self.mt[k] & 0x8000_0000) | (self.mt[(k + 1) % 624] & 0x7fff_ffff);
                self.mt[k] = self.mt[(k + 397) % 624] ^ (y >> 1) ^ if y & 1 == 1 { 0x9908_b0df } else { 0 };
            }
            self.i = 0;
        }
        let mut y = self.mt[self.i];
        self.i += 1;
        y ^= y >> 11; y ^= (y << 7) & 0x9d2c_5680; y ^= (y << 15) & 0xefc6_0000;
        y ^ (y >> 18)
    }
    /// 0 up to 1
    pub fn random(&mut self) -> f64 { let (a, b) = ((self.word() >> 5) as f64, (self.word() >> 6) as f64); (a * 67108864.0 + b) / 9007199254740992.0 }
    pub fn uniform(&mut self, a: f64, b: f64) -> f64 { a + (b - a) * self.random() }
    /// a whole number under n
    pub fn below(&mut self, n: usize) -> usize {
        if n == 0 { return 0 }
        let k = usize::BITS - n.leading_zeros();
        loop { let r = (self.word() >> (32 - k)) as usize; if r < n { return r } }
    }
    pub fn randrange(&mut self, a: i64, b: i64) -> i64 { a + self.below((b - a).max(0) as usize) as i64 }
    pub fn choice<'a, T>(&mut self, s: &'a [T]) -> &'a T { let i = self.below(s.len()); &s[i] }
}
#[cfg(test)]
mod tests {
    use super::Rand;
    #[test]
    fn as_python() {
        // python3 -c "import random as q; r=q.Random(7); print(r.random(),r.uniform(2,3),r.randrange(5),r.choice('abcdefg'),r.randrange(3,9),r.random())"
        let mut r = Rand::new(7);
        assert_eq!(r.random(), 0.32383276483316237);
        assert_eq!(r.uniform(2.0, 3.0), 2.150849173924502);
        assert_eq!(r.randrange(0, 5), 0);
        assert_eq!(*r.choice(&['a', 'b', 'c', 'd', 'e', 'f', 'g']), 'a');
        assert_eq!(r.randrange(3, 9), 7);
        assert_eq!(r.random(), 0.09413004193968255);
    }
}
