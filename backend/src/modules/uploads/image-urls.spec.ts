import { avatarVariants, imageVariants, userSummary } from './image-urls';

describe('imageVariants', () => {
  it('adds resize + format/quality transformations to Cloudinary images', () => {
    const url =
      'https://res.cloudinary.com/demo/image/upload/v1712/lms/images/cover.jpg';
    expect(imageVariants(url)).toEqual({
      small:
        'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_fill,g_auto,w_320,h_180/v1712/lms/images/cover.jpg',
      medium:
        'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_fill,g_auto,w_640,h_360/v1712/lms/images/cover.jpg',
      large:
        'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_fill,g_auto,w_1280,h_720/v1712/lms/images/cover.jpg',
    });
  });

  it('leaves other URLs alone', () => {
    expect(imageVariants('https://example.com/cover.jpg')).toBeNull();
    expect(imageVariants(null)).toBeNull();
    expect(
      imageVariants('https://res.cloudinary.com/demo/video/upload/v1/x.mp4'),
    ).toBeNull();
  });
});

describe('avatarVariants', () => {
  it('crops Cloudinary pictures square around the face', () => {
    const url =
      'https://res.cloudinary.com/demo/image/upload/v1712/lms/images/avatars/me.png';
    expect(avatarVariants(url)).toEqual({
      small:
        'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_fill,g_face,w_64,h_64/v1712/lms/images/avatars/me.png',
      medium:
        'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_fill,g_face,w_160,h_160/v1712/lms/images/avatars/me.png',
      large:
        'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_fill,g_face,w_400,h_400/v1712/lms/images/avatars/me.png',
    });
    expect(avatarVariants('https://bucket.s3.amazonaws.com/me.png')).toBeNull();
  });

  it('summarises a user the same way everywhere', () => {
    expect(userSummary({ id: 'u1', userName: 'mona' })).toEqual({
      id: 'u1',
      userName: 'mona',
      avatar: null,
      avatarVariants: null,
    });
  });
});
